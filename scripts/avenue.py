"""Blender MCP: run each step in the dedicated Genesis | Sud scene."""
from math import pi, sin, cos
from pathlib import Path
from random import Random
import bpy
import numpy as np
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1] / 'apps' / 'web' / 'public' / 'genesis'


def material(name, hexcolor, rough=.62, metal=0, light=0):
    mat = bpy.data.materials.new('AVW '+name)
    rgb = tuple((v/255)**2.2 for v in bytes.fromhex(hexcolor))+(1,)
    mat.diffuse_color = rgb
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = rgb
    shader.inputs['Roughness'].default_value = rough
    shader.inputs['Metallic'].default_value = metal
    if light:
        shader.inputs['Emission Color'].default_value = rgb
        shader.inputs['Emission Strength'].default_value = light
    return mat


SCENE = 'Genesis | Sud'


def texture(mat, kind):
    rng = np.random.default_rng(51)
    y,x = np.mgrid[:512,:512]
    grain = rng.standard_normal(x.shape)
    if kind == 'road':
        height = grain*.12 + rng.uniform(-.08,.08,(128,128))[y//4,x//4]
        tracks = np.exp(-((abs(x-256)-137)/26)**2)
        color = np.array([.31,.32,.34]) * (1+height*1.45-tracks*.23)[:,:,None]
        color[grain>2.1] += .18
    elif kind == 'stone':
        height = grain*.036 + rng.uniform(-.06,.06,(8,4))[y//64,x//128]
        height[(x%128<2)|(y%64<2)] -= .32
        color = np.array([.81,.76,.67]) * (1+height)[:,:,None]
    elif kind == 'bark':
        phase = x + 3*np.sin(y*pi/128+x*.14) + 2*np.cos(y*pi/64)
        height = .055*grain + .11*np.sin(phase*.42) + .065*np.cos(phase*.91)
        color = np.array([.35,.265,.195]) * (1+height*1.6)[:,:,None]
    elif kind == 'weave':
        height = .085*np.sin(x*pi/2)*np.cos(y*pi/2)+.018*grain
        color = None
    elif kind == 'pores':
        height = .024*grain + .012*np.sin(x*.7+y*.27)
        color = None
    else:
        height = .01*grain + .05*np.sin(.37*x+np.sin(y*.036)) + .07*np.cos(x*.11)
        height[x%32<2] -= .31
        color = np.array([.67,.36,.21]) * (1+height)[:,:,None]
    normal = np.dstack([(np.roll(height,1,i)-np.roll(height,-1,i)) for i in (1,0)]
                       + [np.ones_like(height)])
    normal = .5+.5*normal/np.linalg.norm(normal,axis=2,keepdims=True)
    tree = mat.node_tree
    shader = tree.nodes.get('Principled BSDF')
    for name,pixels in [('Color',color),('Normal',normal)]:
        if pixels is None:
            continue
        image = bpy.data.images.new(kind+' '+name,512,512,alpha=False)
        if name=='Normal':
            image.colorspace_settings.name='Non-Color'
        image.pixels.foreach_set(np.dstack((pixels.clip(0,1),np.ones_like(x))).astype('f').ravel())
        image.pack()
        node = tree.nodes.new('ShaderNodeTexImage')
        node.image = image
        if name=='Normal':
            convert = tree.nodes.new('ShaderNodeNormalMap')
            convert.inputs['Strength'].default_value = .6
            tree.links.new(node.outputs['Color'],convert.inputs['Color'])
            tree.links.new(convert.outputs['Normal'],shader.inputs['Normal'])
        else:
            tree.links.new(node.outputs['Color'],shader.inputs['Base Color'])


def start():
    if bpy.context.scene.name != SCENE:
        raise RuntimeError('Select '+SCENE+' first')
    global dark, steel, stone, white, glass, amber, red, wood, green, blue, rubber
    dark = material('Basalt','343e4a',.45,.25)
    steel = material('Aluminium','afb8bc',.26,.76)
    stone = material('Cast stone','d2c5b1')
    white = material('Ivory','faf1da')
    glass = material('Insulated glass','37617a',.15,.58)
    amber = material('Tungsten','ffd288',.32,0,1.6)
    red = material('Carmine','b92922',.24,.42)
    wood = material('Cedar','ad6139')
    green = material('Foliage','476737')
    blue = material('Atlantic','186475',.23,.42)
    rubber = material('Rubber','171d24',.88)
    texture(stone,'stone')
    texture(wood,'wood')


class Model:
    def __init__(self, name):
        self.name = name
        self.points, self.faces, self.palette, self.indices = [], [], [], []
        self.smooth = set()

    def part(self, mat, vertices, faces):
        base = len(self.points)
        self.points.extend((x,-z,y) for x,y,z in vertices)
        if mat not in self.palette:
            self.palette.append(mat)
        for face in faces:
            self.faces.append([i+base for i in face])
            self.indices.append(self.palette.index(mat))

    def box(self, mat, x,y,z, w,h,d):
        self.part(mat, [(x+i*w/2,y+j*h/2,z+k*d/2)
                        for k in (-1,1) for j in (-1,1) for i in (-1,1)],
                  [(0,2,3,1),(4,5,7,6),(0,1,5,4),(2,6,7,3),(0,4,6,2),(1,3,7,5)])

    def tube(self, mat, a,b, r, end=None, n=12):
        axis = (Vector(b)-Vector(a)).normalized()
        u = axis.orthogonal().normalized()
        v = axis.cross(u)
        vertices = [Vector(p)+radius*(cos(2*pi*i/n)*u+sin(2*pi*i/n)*v)
                    for p,radius in [(a,r),(b,r if end is None else end)] for i in range(n)]
        self.part(mat, vertices, [reversed(range(n)),range(n,2*n)]+
                  [(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)])

    def oval(self, mat,x,y,z,w,h,d,n=12):
        first = len(self.faces)
        verts = []
        for k in range(7):
            t = (k-3)*.518
            for i in range(n):
                a = 2*pi*i/n
                verts.append((x+w*cos(t)*cos(a),y+h*sin(t),z+d*cos(t)*sin(a)))
        self.part(mat,verts,[range(n),reversed(range(n*6,n*7))]+
                  [(j+i,j+i+n,j+n+(i+1)%n,j+(i+1)%n) for j in range(0,6*n,n) for i in range(n)])
        self.smooth.update(range(first,len(self.faces)))

    def profile(self,mat,rings,n=16):
        first = len(self.faces)
        verts = [(x+w*cos(i*2*pi/n),y,z+d*sin(i*2*pi/n))
                 for x,y,z,w,d in rings for i in range(n)]
        self.part(mat,verts,[range(n),reversed(range(len(verts)-n,len(verts)))]+[
            (j+i,j+i+n,j+n+(i+1)%n,j+(i+1)%n)
            for j in range(0,len(verts)-n,n) for i in range(n)])
        self.smooth.update(range(first+2,len(self.faces)))

    def finish(self, bevel=0):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.points,[],self.faces)
        for m in self.palette:
            mesh.materials.append(m)
        uv = mesh.uv_layers.new()
        for p,idx in zip(mesh.polygons,self.indices):
            p.material_index = idx
            p.use_smooth = p.index in self.smooth
            name = self.palette[idx].name.split('.')[0]
            if name not in ('AVW Cast stone','AVW Cedar','AVW Asphalt','AVW Bark','AVW Skin','AVW Canvas'):
                continue
            repeat = {'AVW Skin':.18,'AVW Canvas':.48,'AVW Bark':1.2}.get(name,2.6)
            axis = max(range(3),key=lambda k:abs(p.normal[k]))
            for i in p.loop_indices:
                x,y,z = mesh.vertices[mesh.loops[i].vertex_index].co
                uv.data[i].uv = ((y if axis==0 else x)/repeat,(y if axis==2 else z)/repeat)
        obj = bpy.data.objects.new(self.name,mesh)
        obj['prototype'] = self.name
        bpy.context.scene.collection.objects.link(obj)
        if bevel:
            mod = obj.modifiers.new('Edge highlights','BEVEL')
            mod.width,mod.segments = bevel,2
        return obj


def tree(road,leaves,bark,x,z,rng):
    top = rng.uniform(3.65,4.84)
    road.tube(bark,(x,.3,z),(x+.07,top*.72,z),.15,.058)
    for i in range(8):
        a = i*pi/4
        road.tube(bark,(x,.72,z),(x+.37*cos(a),.33,z+.37*sin(a)),.094,.025,6)
    for i in range(13):
        a=i*2.4
        r = 1.08-i*.055
        b = (x+r*cos(a),top-1.28+i*.135,z+r*sin(a))
        road.tube(bark,(x+.05,1.62+i*.083,z),b,.054,.015,7)
        for j in range(4):
            end = Vector(b)+Vector((rng.uniform(-.47,.47),rng.uniform(.22,.68),rng.uniform(-.5,.5)))
            road.tube(bark,b,end,.016,.005,5)
            for k in range(4):
                a = k*pi/2+rng.uniform(-.45,.45)
                twig = Vector((.36*cos(a),rng.uniform(-.13,.34),.36*sin(a)))
                road.tube(bark,end,end+twig,.006,.002,4)
                for t in range(7):
                    angle = a+(-1)**t*rng.uniform(.42,1.43)
                    base = end+twig*(t/7)
                    u = Vector((cos(angle),rng.uniform(-.6,.8),sin(angle)))*rng.uniform(.14,.27)
                    v = Vector((-sin(angle),rng.uniform(-.6,.6),cos(angle)))*rng.uniform(.043,.079)
                    mid = base+u*.43
                    tip = base+u-Vector((0,.043,0))
                    shade = rng.choice(leaves[1:] if end.y>top else leaves[:-1])
                    road.part(shade,[base,mid-v,tip,mid+v,mid+Vector((0,.022,0))],
                              [(0,4,1),(1,4,2),(2,4,3),(3,4,0)])


def grove():
    m = Model('Grove')
    rng = Random(811)
    bark = material('Bark','594432',.94)
    texture(bark,'bark')
    leaves = [material('Moss','264635'),green,material('Sage','729054'),material('Lime','b0b857')]
    petals = [white,material('Poppy','db684b'),material('Heather','9b81b8')]
    for x in (-1.8,0,1.8):
        tree(m,leaves,bark,x,0,rng)
        m.tube(bark,(x,.21,0),(x,.36,0),.21,.14)
        for i in range(110):
            a = i*2.4
            r = rng.uniform(.19,.86)
            base = Vector((x+r*cos(a),.237,r*sin(a)))
            for j in range(5):
                t = j*1.26+a
                v = Vector((cos(t),0,sin(t)))
                w = Vector((-sin(t),0,cos(t)))*.018
                tip = base+v*rng.uniform(.05,.17)+Vector((0,rng.uniform(.08,.29),0))
                m.part(rng.choice(leaves),[base-w,base+w,base+v*.012,tip],
                       [(0,1,3),(1,2,3),(2,0,3)])
            if i%6==0:
                bud = base+Vector((.04,rng.uniform(.24,.43),-.04))
                m.tube(green,base,bud,.005,n=4)
                color = rng.choice(petals)
                for k in range(5):
                    t = a+k*2*pi/5
                    m.oval(color,*(bud+Vector((.029*cos(t),.01,.029*sin(t)))),.023,.012,.023,6)
                m.oval(amber,*bud,.018,.022,.018,6)
    return m.finish()


def street():
    road = Model('Avenue')
    b = road.box
    rng = Random(27)
    asphalt = material('Asphalt','414449',.89)
    texture(asphalt,'road')
    yellow = material('Ochre','efac42')
    bark = material('Bark','594432',.94)
    texture(bark,'bark')
    leaves = [material('Laurel','29482d'),green,material('Sage','637f42'),material('Lime','94a947')]
    b(asphalt,0,.03,0,5.2,.06,54)
    for z in range(-26,27,3):
        if abs(z)>4 and abs(abs(z)-16)>4:
            b(white,0,.071,z,.09,.015,1.46)
    for side in (-1,1):
        x = side*3.29
        for z in range(-26,27):
            if min(abs(z-i) for i in (-16,0,16))<3: continue
            b(stone,x,.08,z,1.38,.16,.986)
            b(white,side*2.64,.108,z,.14,.216,.988)
            b(yellow,side*2.43,.075,z,.065,.014,1.01)
        for z in (-19.6,-12.4,-3.6,3.6,12.4,19.6):
            for i in range(4):
                b(white,side*(.32+i*.58),.092,z,.33,.018,1.16)
        for z in (-22,-9,7,22):
            b(dark,x,.235,z,1.09,.19,1.48)
            tree(road,leaves,bark,x,z,rng)
            b(rubber,side*2.18,.067,z,.36,.012,.65)
            for i in range(11):
                b(dark,side*2.18,.078,z-.3+i*.06,.35,.015,.029)
        for z in (-24,-7,8,24):
            road.tube(dark,(side*.55,.061,z),(side*.55,.075,z),.34,n=24)
            road.tube(steel,(side*.55,.075,z),(side*.55,.079,z),.295,n=24)
            for i in range(7):
                b(dark,side*.55,.083,z-.18+i*.06,.4,.009,.021)
        for z in (-11,5,20):
            a = (side*1.73,.065,z)
            for i in range(14):
                c = (a[0]+rng.uniform(-.12,.12),.065,a[2]+rng.uniform(.08,.2))
                road.tube(rubber,a,c,.009,n=4)
                a = c
        for z in (-6,10):
            for dz in (-.67,.67):
                b(dark,x,.39,z+dz,.54,.47,.07)
            for i in range(5):
                b(wood,x+(i-2)*.109,.65,z,.095,.064,1.8)
            for i in range(3):
                b(wood,x+side*.27,.78+i*.12,z,.065,.106,1.8)
        for z in (5,-12) if side<0 else (-5,12):
            road.tube(dark,(side*3.87,.16,z),(side*3.87,3.54,z),.073,.041)
            b(dark,side*3.65,3.55,z,.67,.09,.28)
            b(amber,side*3.54,3.49,z,.41,.04,.215)
    return road.finish()


def tower():
    m = Model('Terraces')
    b = m.box
    b(glass,0,8,0,7.8,16,6.8)
    for side in (-1,1):
        for floor in range(5):
            y=3.92+2.58*floor
            for bay in range(8):
                x=bay-3.5
                if (floor*5+bay+side)%4==0:
                    b(steel,x,y+.62,side*3.436,.86,.32,.025)
                b(steel,x,y+.81,side*3.455,.96,.035,.046)
            b(wood,side*3.53,y,side*3.49,.64,2.17,.12)
        for x in (-3.78,3.78):
            b(wood,x,1.36,side*3.86,.22,2.72,.08)
            b(amber,x,1.92,side*3.916,.075,.69,.035)
        for i in range(9):
            b(dark,i-4,8,side*3.45,.085,16,.16)
        for i in range(8):
            b(steel,side*3.96,8,i-3.5,.16,16,.075)
        for i in range(6):
            y = 2.85+2.58*i
            b(stone,0,y,side*3.48,8.2,.27,.29)
            b(stone,side*4,y,0,.26,.27,7)
            b(dark,0,y-.31,side*3.42,8,.36,.085)
            if i==5: continue
            for j in range(8):
                if (j+3*i+side)%7==0:
                    b(amber,j-3.5,y+1,side*3.411,.88,1.73,.021)
            x = side*(1.45 if i%2 else -1.45)
            b(stone,x,y,side*3.86,4.86,.16,1.12)
            b(dark,x,y+.97,side*4.37,4.86,.065,.07)
            for j in range(17):
                b(dark,x-2.4+j*.3,y+.52,side*4.37,.036,.91,.036)
            b(wood,x+1.48,y+.25,side*3.97,1.42,.36,.54)
            for j in range(4):
                m.oval(green,x+1+j*.32,y+.53,side*3.97,.24,.29,.22,6)
        for x in (-3.78,-1.27,1.27,3.78):
            b(stone,x,1.36,side*3.57,.34,2.72,.52)
        b(dark,0,2.46,side*3.92,4.44,.16,1.3)
        b(amber,0,2.39,side*4.55,4.36,.055,.05)
        for x in (-.94,0,.94):
            b(steel,x,1.17,side*3.5,.06,2.34,.14)
        for i in range(9):
            b(wood,side*4.1,9,-3.3+i*.22,.24,14,.094)
    b(stone,0,16,0,8.3,.32,7.36)
    b(dark,-1,16.86,0,3.6,1.4,3.5)
    for z in (-1.3,1.3):
        b(steel,2.16,16.62,z,1.68,.98,2.14)
        m.tube(dark,(2.16,17.11,z),(2.16,17.2,z),.69,n=24)
        for i in range(8):
            b(steel,2.16,17.215,z-.53+i*.15,.8,.035,.036)
    return m.finish()


def car():
    m = Model('Coupe')
    stop = material('Tail LED','ff2414',.23,.1,3)
    lens = material('Smoked lens','58151c',.16,.32)
    window = material('Auto glass','253847',.095,.64)
    def body(mat, rings):
        outline = [(-.72,-1),(-.88,-.98),(-.97,-.93),(-1,-.84),
                   (-1,.84),(-.97,.93),(-.88,.98),(-.72,1)]
        outline += [(-x,z) for x,z in reversed(outline)]
        n = len(outline)
        verts = [(x*w,y,z*d+offset) for y,w,d,offset in rings
                 for x,z in outline]
        first = len(m.faces)
        m.part(mat,verts,[reversed(range(n)),range(len(verts)-n,len(verts))]+[
            (k+i,k+(i+1)%n,k+n+(i+1)%n,k+n+i) for k in range(0,len(verts)-n,n) for i in range(n)])
        m.smooth.update(range(first+2,len(m.faces)))
    body(red,[(.18,.78,1.94,0),(.32,.894,2.12,0),(.42,.91,2.14,0),
              (.68,.92,2.09,0),(.775,.89,2.055,-.02),(.83,.84,1.96,-.04)])
    body(window,[(.83,.825,1.52,-.18),(1.34,.665,.91,-.22)])
    body(red,[(1.34,.68,.94,-.22),(1.41,.6,.81,-.23)])
    for s in (-1,1):
        for z in (-1.32,1.32):
            def axle(mat,a,b,r):
                m.tube(mat,(s*a,.35,z),(s*b,.35,z),r,n=24)
            axle(rubber,.74,.965,.35)
            axle(steel,.965,.977,.246)
            axle(dark,.977,.981,.193)
            axle(steel,.981,.998,.07)
            for i in range(7):
                t=2*pi*i/7
                m.tube(steel,(s*.985,.35,z),(s*.985,.35+.22*cos(t),z+.22*sin(t)),.022,n=6)
        for a,b in [(-1.53,-1.03),(-.29,-.29),(1.17,.57)]:
            m.tube(dark if a==-.29 else red,(s*.819,.83,a),(s*.66,1.35,b),.04)
        m.tube(steel,(s*.828,.835,-1.43),(s*.828,.835,1.08),.012)
        m.tube(dark,(s*.79,.91,.78),(s*.92,.96,.78),.029)
        m.oval(red,s*.92,.96,.78,.13,.062,.086)
        m.oval(steel,s*.92,.96,.723,.106,.044,.035)
        m.box(steel,s*.92,.71,-.36,.027,.035,.21)
        m.oval(dark,s*.535,.623,2.083,.222,.074,.062)
        m.box(white,s*.535,.646,2.144,.336,.018,.012)
        for x in (.464,.583):
            m.tube(amber,(s*x,.599,2.125),(s*x,.599,2.15),.031)
        m.box(lens,s*.496,.635,-2.128,.433,.133,.063)
        for y in (.613,.665):
            m.box(stop,s*.496,y,-2.163,.398,.014,.012)
        m.box(stop,s*.69,.639,-2.163,.018,.064,.012)
        m.box(lens,s*.678,.349,-2.121,.152,.028,.032)
        m.tube(steel,(s*.565,.25,-2.01),(s*.565,.25,-2.151),.061,n=24)
        m.tube(rubber,(s*.565,.25,-2.15),(s*.565,.25,-2.154),.049,n=24)
        m.box(rubber,s*.91,.265,0,.054,.085,1.84)
    m.box(rubber,0,.42,2.14,1.21,.19,.045)
    for i in range(4):
        m.box(dark,0,.35+i*.043,2.166,1.16,.012,.012)
    m.box(rubber,0,.635,-2.11,1.44,.17,.05)
    m.box(steel,0,.64,-2.142,.114,.027,.02)
    m.box(red,0,.824,-2.048,1.36,.036,.137)
    m.box(rubber,0,.257,-2.046,1.35,.119,.112)
    m.box(dark,0,.435,-2.147,.545,.158,.034)
    m.box(white,0,.435,-2.17,.49,.117,.016)
    for i in range(7):
        m.box(dark,(i-3)*.055,.435,-2.18,.024,.063,.005)
    return m.finish(.012)


def joint(model, parent, pivot, origin):
    obj = model.finish()
    del obj['prototype']
    center = Vector(pivot)
    for v in obj.data.vertices:
        v.co -= center
    obj.parent = parent
    obj.location = center-Vector(origin)
    return obj


def motion(obj, name, poses, turns=None):
    for frame,angle,height in poses:
        obj.rotation_euler.x = angle
        if turns:
            obj.rotation_euler.z = turns[frame]
        obj.location.z = height
        obj.keyframe_insert('rotation_euler',frame=frame)
        obj.keyframe_insert('location',frame=frame)
    data = obj.animation_data
    action = data.action
    action.name = obj.name+' '+name
    data.action = None
    track = data.nla_tracks.new()
    track.name = name
    track.strips.new(name,1,action)
    track.mute = name!='Walk'
    obj.rotation_euler = (0,0,0)
    obj.location.z = poses[0][2]


def resident():
    root = bpy.data.objects.new('Citizen',None)
    root['prototype'] = 'Resident'
    bpy.context.scene.collection.objects.link(root)
    m = Model('Torso')
    blue = material('Canvas','235975',.89)
    wood = material('Leather','874427',.78)
    skin = material('Skin','bf805c')
    texture(skin,'pores')
    texture(blue,'weave')
    skin.node_tree.nodes.get('Principled BSDF').inputs['Subsurface Weight'].default_value = .075
    hair = material('Hair','382624')
    lip = material('Lips','934e40')
    iris = material('Iris','547469',.24)
    m.oval(dark,0,.93,0,.17,.112,.114)
    m.profile(blue,[(0,y,0,w,d) for y,w,d in [
        (.928,.181,.133),(.962,.184,.137),(1,.172,.126),(1.1,.158,.114),
        (1.245,.183,.142),(1.346,.207,.135),(1.405,.205,.102),(1.456,.087,.083)]])
    m.tube(skin,(0,1.41,0),(0,1.555,.009),.065,.052)
    m.tube(dark,(0,1.42,0),(0,1.472,0),.109,.086)
    torso = m
    head = m = Model('Gaze')
    first = len(m.points)
    m.profile(skin,[(0,y,z,w,d) for y,z,w,d in [
        (1.501,.055,.029,.05),(1.514,.039,.052,.075),(1.535,.023,.069,.091),
        (1.572,.017,.079,.101),(1.599,.014,.088,.104),(1.625,.012,.087,.096),
        (1.648,.009,.088,.106),(1.688,.005,.091,.107),(1.745,0,.069,.08),(1.771,0,.024,.032)]],48)
    for i in range(first,len(m.points)):
        x,y,z = m.points[i]
        if y < -.04:
            cheek = np.exp(-((abs(x)-.052)/.024)**2-((z-1.599)/.023)**2)
            socket = np.exp(-((abs(x)-.033)/.022)**2-((z-1.625)/.013)**2)
            m.points[i] = (x,y-.006*cheek+.003*socket,z)
    m.oval(hair,0,1.714,-.013,.102,.077,.118,18)
    m.oval(hair,0,1.661,-.051,.101,.103,.075)
    for i in range(13):
        u = (i-6)/6
        m.oval(hair,u*.071,1.73+.017*sin(u*3),.077-.036*u*u,.031,.047,.038)
    m.profile(skin,[(0,y,z,w,d) for y,z,w,d in [
        (1.579,.117,.009,.005),(1.588,.123,.014,.015),
        (1.597,.121,.012,.016),(1.624,.106,.008,.009),(1.645,.105,.011,.009)]])
    m.oval(lip,0,1.552,.116,.022,.005,.004)
    m.oval(hair,0,1.555,.119,.022,.0013,.002)
    highlight = material('Chestnut','633e30',.7)
    for i in range(32):
        u = (i-15.5)/16
        a = (u*.079,1.716+.017*sin(u*3),.115-.04*u*u)
        b = (u*.077-.006,1.752+.017*sin(u*3),.112-.04*u*u)
        c = (u*.067-.016,1.775+.017*sin(u*3),.078-.035*u*u)
        m.tube(highlight,a,b,.0006,.0012,5)
        m.tube(highlight,b,c,.0012,.0005,5)
    m = torso
    zipline = [(0,y,z) for y,z in [(.934,.137),(.962,.14),(1,.129),(1.1,.117),
                                    (1.245,.145),(1.346,.138),(1.405,.105),(1.43,.098)]]
    for a,b in zip(zipline,zipline[1:]):
        m.tube(steel,a,b,.0035,n=6)
    m.box(steel,0,1.366,.134,.011,.027,.006)
    m.oval(wood,0,1.202,-.154,.155,.213,.092)
    m.box(dark,0,1.15,-.231,.21,.112,.035)
    limbs = []
    for s in (-1,1):
        m = head
        m.oval(skin,s*.09,1.608,.006,.014,.029,.019)
        m.oval(lip,s*.096,1.608,.016,.006,.017,.009)
        m.oval(hair,s*.008,1.584,.131,.003,.0018,.002,8)
        m.oval(hair,s*.086,1.663,.025,.011,.04,.032)
        m.oval(skin,s*.012,1.587,.119,.008,.007,.009)
        m.oval(lip,s*.009,1.559,.116,.014,.004,.004)
        m.oval(white,s*.034,1.625,.1,.015,.006,.008)
        m.oval(iris,s*.033,1.625,.108,.006,.006,.0025)
        m.oval(rubber,s*.033,1.625,.1104,.0032,.0034,.001)
        m.oval(white,s*.033-.002,1.627,.1115,.0012,.0012,.001,8)
        m.tube(skin,(s*.019,1.623,.106),(s*.034,1.619,.106),.0016,n=7)
        m.tube(skin,(s*.034,1.619,.106),(s*.048,1.623,.099),.0016,n=7)
        lid = [(s*.018,1.624,.107),(s*.029,1.631,.108),
               (s*.04,1.631,.105),(s*.05,1.625,.098)]
        for a,b in zip(lid,lid[1:]):
            m.tube(skin,a,b,.0026,n=8)
            m.tube(hair,Vector(a)+Vector((0,-.001,.002)),Vector(b)+Vector((0,-.001,.002)),.0009,n=6)
        m.tube(hair,(s*.016,1.644,.113),(s*.042,1.65,.103),.0038,.004)
        m.tube(hair,(s*.042,1.65,.103),(s*.058,1.646,.089),.004,.0015)
        m = torso
        m.tube(dark,(s*.015,1.43,.096),(s*.103,1.398,.073),.015,.017)
        m.tube(dark,(s*.042,1.015,.127),(s*.114,1.098,.084),.006)
        strap = [(s*.13,1.39,-.09),(s*.13,1.45,0),(s*.13,1.38,.098),
                 (s*.113,1.23,.126),(s*.135,1.08,.076),(s*.16,1.07,-.08)]
        for a,b in zip(strap,strap[1:]):
            m.tube(wood,a,b,.017)
        torso = m
        side = 'Left' if s<0 else 'Right'
        leg = m = Model(side+'Leg')
        m.profile(dark,[(s*x,y,z,w,d) for x,y,z,w,d in [
            (.12,.113,s*.17,.055,.058),(.12,.17,s*.164,.064,.068),
            (.115,.32,s*.129-.015,.068,.079),(.111,.45,s*.094+.015,.058,.064),
            (.105,.515,s*.085+.034,.068,.077),(.1,.62,s*.066+.026,.073,.082),
            (.09,.8,s*.024,.091,.108),(.082,.953,0,.088,.103)]])
        m.oval(white,s*.12,.081,s*.17+.043,.071,.078,.141)
        m.box(rubber,s*.12,.023,s*.17+.047,.134,.039,.254)
        arm = m = Model(side+'Arm')
        m.profile(blue,[(s*x,y,z,r,r*1.12) for x,y,z,r in [
            (.241,1.08,-s*.097,.054),(.221,1.213,-s*.047,.068),(.205,1.338,0,.075),
            (.188,1.39,0,.062),(.178,1.414,0,.024)]])
        lower = m = Model(side+'Forearm')
        wrist = -s*.17+.079
        m.tube(dark,(s*.246,.823,wrist),(s*.246,.857,wrist),.045,.047)
        m.profile(blue,[(s*x,y,z,r,r*1.12) for x,y,z,r in [
            (.246,.827,wrist,.041),(.246,.87,wrist,.046),(.246,.977,-s*.13+.035,.057),
            (.241,1.08,-s*.097,.054)]])
        m.oval(blue,s*.241,1.08,-s*.097,.054,.055,.06)
        m.oval(skin,s*.246,.795,wrist,.032,.058,.043)
        for j in range(4):
            m.oval(skin,s*.246,.747,wrist+(j-1.5)*.016,.012,.041-abs(j-1)*.004,.009,7)
        m.oval(skin,s*.223,.794,wrist+.036,.014,.036,.019)
        limbs.append((s,leg,arm,lower))
        m = torso
    hip = (0,0,.935)
    body = joint(m,root,hip,(0,0,0))
    gaze = joint(head,body,(0,0,1.505),hip)
    frames = [(1+i*6,i*pi/2) for i in range(5)]
    poses = {
        'Idle':(.012,.935,.004),'Walk':(-.04,.94,.018),'Work':(-.16,.93,.014),
        'Eat':(-.048,.935,.009),'Sleep':(-pi/2,.29,.008),
        'Read':(.065,.935,.004),'Talk':(-.018,.935,.006),
    }
    for s,leg,arm,lower in limbs:
        shoulder = (s*.205,0,1.338)
        thigh = joint(leg,body,(s*.082,0,.935),hip)
        upper = joint(arm,body,shoulder,hip)
        forearm = joint(lower,upper,(s*.241,s*.097,1.08),shoulder)
        for clip,angles in {
            'Idle': lambda t: (0,.018*sin(t),0),
            'Walk': lambda t: (s*(.18+.37*sin(t)),-s*(.18+.38*sin(t)),-.14),
            'Work': lambda t: (.16,-.69+s*.27*sin(t),-.76+.34*cos(t)),
            'Eat': lambda t: (0,-.6-.27*cos(t),-1.52-.62*cos(t)) if s==1 else (0,-.24,-.91),
            'Sleep': lambda t: (s*.18,-s*.18,0),
            'Read': lambda t: (-.065,-.46-s*.18,-1.42+.055*s*sin(t)),
            'Talk': lambda t: (.018,-s*.18-.22-.14*sin(t),-.68+s*.45*cos(t)),
        }.items():
            for i,obj in enumerate((thigh,upper,forearm)):
                motion(obj,clip,[(frame,angles(t)[i],obj.location.z) for frame,t in frames])
    for clip in poses:
        tilt,height,bob = poses[clip]
        motion(body,clip,[(frame,tilt,height+bob*(cos(t*2) if clip=='Walk' else sin(t))) for frame,t in frames])
        pitch = {'Read':.5,'Work':.34,'Eat':.11,'Walk':.04}.get(clip,0)
        turn = {'Idle':.25,'Talk':.16,'Read':.065,'Sleep':0}.get(clip,.035)
        nod = .085 if clip=='Talk' else 0 if clip=='Sleep' else .018
        motion(gaze,clip,[(frame,pitch+nod*cos(t),gaze.location.z) for frame,t in frames],
               {frame:turn*sin(t) for frame,t in frames})
    body.location.z = hip[2]
    return root


def place(obj,x,y,z=0,turn=0,tint=None):
    item = obj.copy()
    del item['prototype']
    bpy.context.scene.collection.objects.link(item)
    copies = {obj:item}
    for child in obj.children_recursive:
        copy = child.copy()
        bpy.context.scene.collection.objects.link(copy)
        copy.parent = copies[child.parent]
        copies[child] = copy
    item.location = (x,y,z)
    item.rotation_euler.z = turn
    if tint:
        for part in copies.values():
            for slot in part.material_slots:
                if slot.material==red or slot.material.name.startswith('AVW Canvas'):
                    slot.link = 'OBJECT'
                    slot.material = tint
    return item


def daylight(scene):
    scene.world.use_nodes = True
    nodes = scene.world.node_tree.nodes
    links = scene.world.node_tree.links
    sky = nodes.new('ShaderNodeTexSky')
    sky.sun_elevation = .19
    sky.sun_rotation = 1.72
    sky.sun_disc = False
    sky.altitude = 120
    sky.aerosol_density = 1.7
    background = nodes.get('Background')
    background.inputs['Strength'].default_value = .38
    links.new(sky.outputs['Color'],background.inputs['Color'])
    scene.view_settings.exposure = .65


def skyline():
    rng = Random(83)
    block = Model('Horizon')
    for row in range(2):
        for i in range(-5,6):
            x = i*8+row*3
            z = -37-row*10
            h = rng.randint(5,11+row*18)
            block.box(dark,x,h/2,z,7.6,h,7)
            for j in range(1,h,3):
                block.box(stone,x,j,z+3.52,7.6,.26,.17)
                for k in range(5):
                    block.box(amber if rng.random()<.1 else glass,x-3+k*1.5,j+1,z+3.52,1.24,1.6,.1)
            block.box(steel,x,h+.45,z,3.4,.9,3)
    block.box(dark,0,-.11,-37,80,.18,25)
    block.finish()


def bus(south=False):
    m = Model('Express' if south else 'Bus')
    paint = material('Transit','16836e' if south else '216996',.34,.32)
    window = material('Bus glass','163349',.12,.62)
    m.box(paint,0,.79,0,6.68,1.1,1.94)
    m.box(white,0,1.31,0,6.7,.17,1.96)
    m.box(window,0,1.96,0,6.64,1.14,1.92)
    m.box(white,0,2.61,0,6.7,.19,1.96)
    m.box(steel,-.38,2.79,0,3.21,.18,1.36)
    for s in (-1,1):
        for x in (-2.1,2.1):
            for mat,r,d in [(rubber,.4,1.02),(steel,.26,1.034),(dark,.126,1.05)]:
                m.tube(mat,(x,.4,s*.85),(x,.4,s*d),r,n=28)
        for i in range(7):
            m.box(dark,-3.24+i*1.08,1.95,s*.967,.062,1.15,.04)
        for x in (-.45,.12):
            m.box(dark,x,1.39,s*.99,.56,2.26,.047)
            m.box(window,x,1.47,s*1.019,.48,1.94,.022)
        m.box(amber,3.35,.69,s*.69,.055,.13,.34)
        m.box(red,-3.35,.71,s*.79,.055,.41,.15)
        m.box(steel,s*3.36,.37,0,.09,.16,1.91)
    m.box(rubber,3.33,2.29,0,.05,.38,1.87)
    number = [(2.39,.17,.04,.19),(2.34,.25,.1,.04),(2.29,.17,.04,.19),
              (2.24,.09,.1,.04),(2.19,.17,.04,.19)] if south else [(2.29,.17,.24,.05)]
    for y,z,h,w in [(2.29,-.26,.24,.05),(2.19,-.15,.04,.22),*number]:
        m.box(amber,3.36,y,z,.022,h,w)
    return m.finish(.018)


def service_district():
    scene = bpy.context.scene
    public_buildings([('station',-24,'GARE ROUTIÈRE'),('hospital',-16,'HÔPITAL'),
                      ('school',16,'ÉCOLE'),('supermarket',24,'SUPERMARCHÉ')])
    coach = bus()
    coach.location = (-22,16,.075)
    for x,name in [(20,'École et marché'),(-20,'Gare et hôpital')]:
        cam = bpy.data.objects.new(name,bpy.data.cameras.new(name))
        scene.collection.objects.link(cam)
        cam.location = (x*.82,8,4.7)
        cam.data.lens = 23
        cam.rotation_euler = (Vector((x,20,2.1))-cam.location).to_track_quat('-Z','Y').to_euler()
        scene.camera = cam


def civic_center():
    scene = bpy.context.scene
    camera = bpy.data.objects.new('Centre civique',bpy.data.cameras.new('Centre civique'))
    scene.collection.objects.link(camera)
    camera.location = (0,9,5.6)
    camera.data.lens = 16
    camera.rotation_euler = (Vector((0,22,2.15))-camera.location).to_track_quat('-Z','Y').to_euler()
    public_buildings([('library',-8,'BIBLIOTHÈQUE'),('office',8,'BUREAU MUNICIPAL')])


def south_district():
    scene = bpy.context.scene
    public_buildings([('farm',-28,'FERME DES PRÉS'),('orchard',-20,'VERGER DU SUD'),
                      ('factory',-12,'USINE DES HALLES'),('elm',-4,'TILLEULS 1'),
                      ('elm',4,'TILLEULS 2'),('station',12,'GARE DU SUD'),
                      ('elm',20,'STUDIO RIVES 1'),('elm',28,'STUDIO RIVES 2')],-32)
    avenue = Model('Boulevard')
    avenue.box(green,0,-.18,36,80,.3,22)
    avenue.box(stone,0,.02,36.7,65,.1,2.8)
    avenue.box(dark,-2,.035,41,71,.07,5.6)
    avenue.box(dark,-35,.035,26.4,5.2,.07,33.8)
    avenue.box(dark,-30,.035,11.55,10,.07,4.4)
    for i in range(16):
        avenue.box(white,-31+i*4,.079,41,2,.01,.11)
    for x in range(-24,33,8):
        avenue.tube(steel,(x,.07,37.8),(x,3.5,37.8),.067,.04)
        avenue.box(steel,x,3.51,38.2,.29,.1,1.07)
        avenue.box(amber,x,3.44,38.46,.25,.04,.54)
    avenue.finish()
    bus(south=True).location = (12,-39.6,.09)
    for name,eye,focus,lens in [
        ('Panorama Sud', (6,-75,28),(0,-32,2),23),
        ('Production', (-24,-49,7),(-20,-32,2.5),24),
        ('Tilleuls et Rives', (21,-52,6),(12,-32,2),21)]:
        cam = bpy.data.objects.new(name,bpy.data.cameras.new(name))
        scene.collection.objects.link(cam)
        cam.location,cam.data.lens = eye,lens
        cam.rotation_euler = (Vector(focus)-Vector(eye)).to_track_quat('-Z','Y').to_euler()
    scene.camera = scene.objects['Panorama Sud']


def public_buildings(buildings, y=23):
    scene = bpy.context.scene
    for asset,x,label in buildings:
        bpy.ops.import_scene.gltf(filepath=str(ROOT/(asset+'.glb')))
        for obj in bpy.context.selected_objects:
            if not obj.parent:
                obj.location += Vector((x,y,0))
        font = bpy.data.curves.new(label,'FONT')
        font.body, font.align_x, font.align_y = label,'CENTER','CENTER'
        font.size, font.extrude = .245,.008
        font.materials.append(amber)
        sign = bpy.data.objects.new(label,font)
        scene.collection.objects.link(sign)
        sign.location = (x,y-3.2,3.03)
        sign.rotation_euler.x = pi/2
        light = bpy.data.lights.new(asset,'POINT')
        light.energy,light.color,light.shadow_soft_size = 145,(1,.76,.5),.5
        lamp = bpy.data.objects.new(asset,light)
        scene.collection.objects.link(lamp)
        lamp.location = (x,y,2.6)
    bpy.ops.object.select_all(action='DESELECT')


def city():
    scene = bpy.context.scene
    scene.world = bpy.data.worlds.new('Genesis Sky')
    scene.world.color = (.25,.36,.55)
    daylight(scene)
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    scene.world.cycles.sampling_method = 'MANUAL'
    scene.world.cycles.sample_map_resolution = 512
    sun = bpy.data.lights.new('Fin de jour','SUN')
    sun.energy,sun.angle,sun.color = 5,.055,(1,.61,.31)
    s = bpy.data.objects.new('Soleil',sun)
    scene.collection.objects.link(s)
    s.rotation_euler = Vector((.16,-1,-.42)).to_track_quat('-Z','Y').to_euler()
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    for x,y in [(-3.89,-5),(3.89,5),(-3.89,12),(3.89,-12)]:
        light = bpy.data.lights.new('Lamp','POINT')
        light.energy,light.color,light.shadow_soft_size = 105,(1,.62,.28),.36
        obj = bpy.data.objects.new('Lamp',light)
        scene.collection.objects.link(obj)
        obj.location = (x,y,3.08)
    base = Model('Terrain')
    base.box(stone,0,-.16,0,54,.3,60)
    for z in (-16,0,16):
        base.box(dark,0,.0375,z,54,.075,5.2)
    base.finish()
    skyline()
    for name,x,z in [('northstar',-7.5,-8),('elm',7,6.7),('elm',14,6.7),('elm',21,6.7)]:
        bpy.ops.import_scene.gltf(filepath=str(ROOT/(name+'.glb')))
        for o in bpy.context.selected_objects:
            if not o.parent:
                o.location.x += x
                o.location.y -= z
    bpy.ops.object.select_all(action='DESELECT')
    block = tower()
    block.location = (-8,-9,0)
    civic_center()
    service_district()
    for x,y,h in [(8,9,14),(-18,-9,26),(-8,-23,16),(8,-23,21)]:
        place(block,x,y).scale.z = h/16
    cam = bpy.data.objects.new('Promenade',bpy.data.cameras.new('35 mm'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.lens = 29
    cam.data.dof.use_dof = True
    cam.data.dof.focus_distance = 4.95
    cam.data.dof.aperture_fstop = 5.6
    cam.location = (3.55,-15.9,1.68)
    cam.rotation_euler = (Vector((1.1,4,1.65))-cam.location).to_track_quat('-Z','Y').to_euler()
    for a in bpy.context.window_manager.windows[0].screen.areas:
        if a.type=='VIEW_3D':
            v = a.spaces.active
            v.overlay.show_overlays = False
            v.shading.type = 'SOLID'
            v.shading.color_type = 'MATERIAL'
            v.shading.show_cavity = True
            v.region_3d.view_perspective = 'PERSP'
            v.region_3d.view_location = (0,4,4.7)
            v.region_3d.view_distance = 20
            v.region_3d.view_rotation = cam.rotation_euler.to_quaternion()
            a.tag_redraw()


def traffic():
    coupe = car()
    coupe.location = (-1.24,-10,.075)
    for y,c in [(-5,blue),(6,white),(15,blue),(23,white)]:
        place(coupe,1.25 if y!=6 else -1.24,y,.075,pi if y!=6 else 0,c)
    person = resident()
    person.location = (3.23,-11,.16)
    for x,y,t,c in [(-3.42,-12,pi,red),(-3.32,-4,.4,white),(3.2,-4,pi,wood),
                    (3.44,6,0,red),(-3,5,2,blue),(-3.4,11,1,wood),(3,15,0,blue)]:
        place(person,x,y,.16,t,c)


def export(names=('Avenue','Terraces','Resident','Coupe','Bus')):
    scene = bpy.context.scene
    if scene.name != SCENE:
        raise RuntimeError('Wrong scene')
    for name in names:
        obj, = [o for o in scene.objects if o.get('prototype')==name]
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        for child in obj.children_recursive:
            child.select_set(True)
        pos = obj.location.copy()
        try:
            obj.location = (0,0,0)
            bpy.context.view_layer.update()
            bpy.ops.export_scene.gltf(filepath=str(ROOT/(name.lower()+'.glb')),
                                      use_selection=True,use_active_scene=True,export_apply=True,export_format='GLB',
                                      export_animation_mode='NLA_TRACKS',export_animations=name=='Resident',
                                      export_optimize_animation_size=False,export_optimize_animation_keep_anim_object=True)
        finally:
            obj.location = pos
            obj.select_set(False)
            for child in obj.children_recursive:
                child.select_set(False)
