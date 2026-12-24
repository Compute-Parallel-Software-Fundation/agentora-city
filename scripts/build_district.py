"""Run in a separate Blender process with --background --factory-startup."""
from math import cos, sin, pi
from pathlib import Path
import sys
import bpy
import numpy as np

if not bpy.app.background or bpy.data.filepath:
    raise RuntimeError("Use an empty background Blender process")

output = Path(__file__).resolve().parents[1] / "apps" / "web" / "public" / "genesis"
output.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)


def surface(name, color, rough=.65, metal=0, pattern=None):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    tree = material.node_tree
    shader = tree.nodes.get("Principled BSDF")
    base = np.array([v / 255 for v in bytes.fromhex(color)])
    rgb = tuple(base ** 2.2) + (1,)
    shader.inputs["Base Color"].default_value = rgb
    shader.inputs["Roughness"].default_value = rough
    shader.inputs["Metallic"].default_value = metal
    if name == "Opal":
        shader.inputs["Emission Color"].default_value = rgb
        shader.inputs["Emission Strength"].default_value = 1
    if name == "Glass":
        shader.inputs["Alpha"].default_value = .23
        material.surface_render_method = 'BLENDED'
    if pattern:
        rng = np.random.default_rng(42)
        y, x = np.mgrid[:512, :512]
        noise = rng.normal(0, .035, x.shape)
        if pattern == "brick":
            u = (x + 32 * (y // 32)) % 512
            tone = rng.uniform(.78, 1.1, (16, 8))[y // 32, u // 64] + noise
            pixels = np.where(((u % 64 < 2) | (y % 32 < 2))[:, :, None],
                              [.62, .56, .49], tone[:, :, None] * base)
        else:
            grain = np.sin(.62*y + 2*np.sin(x*pi/128) + np.sin(y*.12))
            tone = .94 + noise + .075*grain + rng.uniform(-.1, .1, 16)[y // 32]
            tone[y % 32 == 0] *= .64
            pixels = tone[:, :, None] * base
        image = bpy.data.images.new(name, 512, 512, alpha=False)
        image.pixels.foreach_set(np.dstack((pixels.clip(0, 1), np.ones_like(x))).astype('f').ravel())
        image.pack()
        tex = tree.nodes.new("ShaderNodeTexImage")
        tex.image = image
        tree.links.new(tex.outputs["Color"], shader.inputs["Base Color"])
    return material


brick = surface("Fired clay", "b46648", pattern="brick")
oak = surface("Oiled oak", "b47a48", .43, pattern="oak")
stone = surface("Limestone", "e3d7be")
steel = surface("Graphite", "34424a", .34, .55)
brass = surface("Brass", "dfa654", .25, .78)
glass = surface("Glass", "86bdd3", .13, .28)
teal = surface("Petrol", "17504e", .54)
linen = surface("Linen", "fff2d9", .91)
lamp = surface("Opal", "ffcf82")
rust = surface("Velvet", "b64b2d", .88)
transit = surface("Transit", "216996", .38, .35)
produce = surface("Produce", "729443")


class Batch:
    """Build in viewer coordinates. Blender's glTF exporter restores Y-up."""
    def __init__(self):
        self.vertices, self.faces, self.slots, self.indices = [], [], [], []

    def solid(self, mat, points, faces):
        start = len(self.vertices)
        self.vertices.extend((x, -z, y) for x, y, z in points)
        if mat not in self.slots:
            self.slots.append(mat)
        for face in faces:
            self.faces.append(tuple(start + i for i in face))
            self.indices.append(self.slots.index(mat))

    def box(self, mat, x, y, z, w, h, d):
        self.solid(mat, [(x+a*w/2, y+b*h/2, z+c*d/2)
                         for c in (-1, 1) for b in (-1, 1) for a in (-1, 1)],
                   [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4),
                    (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)])

    def round(self, mat, x, y, z, radius, height, top=None):
        n = 16
        points = [(x+r*cos(i*2*pi/n), level, z+r*sin(i*2*pi/n))
                  for level, r in [(y-height/2, radius), (y+height/2, top if top is not None else radius)]
                  for i in range(n)]
        self.solid(mat, points, [range(n), reversed(range(n, 2*n))] +
                   [(i, i+n, (i+1) % n+n, (i+1) % n) for i in range(n)])

    def finish(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.vertices, [], self.faces)
        for mat in self.slots:
            mesh.materials.append(mat)
        uv = mesh.uv_layers.new()
        for face, slot in zip(mesh.polygons, self.indices):
            face.material_index = slot
            axis = max(range(3), key=lambda k: abs(face.normal[k]))
            for i in face.loop_indices:
                x, y, z = mesh.vertices[mesh.loops[i].vertex_index].co
                uv.data[i].uv = ((y if axis == 0 else x)/2.8, (y if axis == 2 else z)/2.8)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        if name == "Interior":
            bevel = obj.modifiers.new("Soft edges", 'BEVEL')
            bevel.width, bevel.segments = .014, 2


def service_hall(name, shell, detail, interior):
    b, trim, f = shell.box, detail.box, interior.box
    accent = {"hospital":teal, "school":brass, "supermarket":produce, "station":transit}[name]
    b(accent, 0, 4.12, 0, 6.55, .18, 6.58)
    for s in (-1, 1):
        trim(accent, s*2.96, 1.8, 3.18, .26, 3.32, .17)
        trim(accent, s*1.94, .46, 3.13, 2.08, .33, .09)
    f(oak, 0, .86, -2.24, 3.76, 1.32, 1.18)
    f(stone, 0, 1.56, -2.24, 3.85, .1, 1.22)
    if name == "hospital":
        b(linen, 0, 5.07, 0, 5.82, 1.8, 5.8)
        for s in (-1, 1):
            for i in range(3):
                trim(teal, s*(1+i*.72), 5.05, 2.92, .61, 1.14, .06)
            for w,h in ((.15,.55),(.55,.15)):
                trim(teal, s*2.15, 3.04, 3.15, w, h, .09)
        b(teal, 0, 6.02, 0, 6.12, .16, 6.1)
        interior.round(steel, 1.83, 1.56, .42, .045, .7)
        f(steel, 1.83, 1.86, .42, .13, .69, 1.16)
        f(teal, 1.75, 1.86, .42, .045, .57, 1.05)
        for i,h in enumerate([.03,.04,.13,.32,.16,.05,.03,.08,.04,.03]):
            f(lamp, 1.72, 1.82+h/2, .02+i*.09, .02, h, .05)
        f(linen, 0, 1.74, -2.2, 3.55, .22, .94)
        f(teal, -1.18, 1.93, -2.2, .76, .18, .82)
    elif name == "school":
        for i in range(12):
            trim(oak, (i-5.5)*.52, 4.37, 0, .12, .34, 6.64)
        f(teal, 0, 2.45, -2.76, 3.68, 1.49, .12)
        for i in range(6):
            for j in range(i+1):
                interior.round(brass, -.9+i*.35, 1.65+j*.115, -2, .084, .102)
            f(linen, -1.5+i*.46, 2.27, -2.68, .29, .025, .018)
        for z in (0,1):
            f(linen, 1.82, 1.26, z, .54, .04, .68)
            f(brass, 1.82, 1.29, z, .5, .02, .024)
    elif name == "supermarket":
        for i in range(10):
            trim(produce if i%2 else linen, (i-4.5)*.62, 2.47, 4, .62, .24, .1)
        for j in range(5):
            x = (j-2)*.73
            f(oak, x, 1.65, -2.22, .7, .15, .94)
            for k in range(12):
                interior.round((rust,produce,brass)[j%3], x+(k%3-1)*.2, 1.77, -2.55+k//3*.22, .093, .16, .063)
        f(steel, 1.76, 1.36, .65, .64, .22, .69)
        f(teal, 1.85, 1.64, .65, .12, .42, .61)
    else:
        b(transit, 0, 4.28, 2.76, 6.55, .16, 2.64)
        f(steel, 0, 2.41, -2.65, 3.74, 1.4, .12)
        for i in range(5):
            for x,w in [(-1.38,.32),(-.3,1.44),(1.39,.53)]:
                f(lamp if i==0 else stone, x, 2.9-i*.23, -2.57, w, .055, .03)
        for z in (0,1):
            f(transit, 1.86, 1.71, z, .45, .95, .72)
            f(lamp, 1.62, 1.87, z, .03, .37, .55)
            f(steel, 1.62, 1.48, z, .03, .056, .34)


def room_details(name, interior):
    f = interior.box
    accent = {"elm":rust, "northstar":brass, "hospital":teal, "school":produce,
              "station":transit, "supermarket":rust, "library":oak, "office":steel,
              "farm":produce, "orchard":rust, "factory":brass}[name]
    # Keep all additions over existing furniture, away from the walking aisle.
    f(oak, -2.85, 2.28, 0, .07, 1.24, 2.56)
    f(linen, -2.806, 2.28, 0, .024, 1.13, 2.45)
    for i in range(17):
        z = (i-8)*.13
        h = .38+.22*cos(i*.88+len(name))+.09*sin(i*3)
        f(accent, -2.783, 1.81+h/2, z, .032, h, .118)
        f(brass, -2.781, 1.8+h+.07, z, .03, .028, .115)
    for side in (-1,1):
        f(brass, -2.81, 2.23, side*1.62, .17, .06, .2)
        interior.round(lamp, -2.77, 2.4, side*1.62, .099, .31, .075)
        f(stone, side*1.19, .222, .18, .034, .006, 3.05)
        for j in range(9):
            f(accent, side*1.11, .222, .18+(j-4)*.32, .07, .006, .16)
    if name in ("elm","northstar","library","office"):
        interior.round(stone, 2.37, 1.36, -.43, .115, .24, .16)
        interior.round(steel, 2.37, 1.48, -.43, .144, .012)
        for i in range(12):
            a = i*2.4
            x, z = 2.37+.22*cos(a), -.43+.22*sin(a)
            y = 1.58+.19*(i%4)/3
            interior.solid(produce if i%2 else teal,
                [(2.37,1.48,-.43),(x-.059*sin(a),y,z+.059*cos(a)),
                 (x+.059*sin(a),y,z-.059*cos(a)),(x,y+.08,z)],
                [(0,1,2),(0,3,1),(0,2,3),(1,3,2)])
    if name in ("elm","school","library"):
        for i in range(3):
            y = 1.27+i*.067
            f((rust,teal,transit)[i], 2.15, y, 1.38, .43, .065, .31)
            f(linen, 2.13, y, 1.38, .411, .042, .295)
    if name == "hospital":
        for i in range(4):
            z = -.56+i*.19
            interior.round(stone, 1.83, 1.333, z, .06, .186)
            interior.round(teal, 1.83, 1.37, z, .062, .048)
            interior.round(steel, 1.83, 1.451, z, .049, .05)
    if name == "northstar":
        for x in (-1.45, 0, 1.45):
            interior.round(linen, x, .92, -1.88, .14, .029)
            interior.round(stone, x, 1.002, -1.88, .065, .134, .092)
            interior.round(steel, x, 1.07, -1.88, .079, .008)
    if name in ("station","supermarket","office"):
        z = 1.48 if name=="office" else -.42
        for i in range(5):
            f((transit,teal,rust)[i%3], 2.24, 1.26+i*.042, z, .32, .041, .48)
            f(linen, 2.13, 1.26+i*.042, z, .115, .043, .27)


def production_hall(name, shell, detail, interior):
    b, f = shell.box, interior.box
    factory = name=="factory"
    accent = steel if factory else produce if name=="farm" else rust
    b(accent, 0, 4.14, 0, 6.54, .18, 6.54)
    f(oak, 0, .7, -2.22, 3.84, 1, 1.24)
    if factory:
        for x in (-1.9, -1.1):
            detail.round(steel, x, 5.48, -1.7, .33, 2.6)
            for y in (5.94, 6.46):
                detail.round(brass, x, y, -1.7, .345, .24)
        for i in range(12):
            detail.box(brass, (i-5.5)*.49, 3.64, 3.19, .27, .29, .08)
        f(steel, 0, 1.26, -2.22, 4, .15, 1.28)
        for i in range(16):
            f(stone, (i-7.5)*.24, 1.36, -2.22, .2, .07, 1.18)
        for x in (-1.45, -.34, .88):
            f(oak, x, 1.7, -2.22, .85, .6, .8)
            f(brass, x, 1.71, -2.22, .09, .62, .82)
            f(linen, x+.22, 1.76, -1.81, .24, .13, .02)
        return
    for z in (-1.8, 0, 1.8):
        b(oak, 0, 4.39, z, 5.65, .36, 1.18)
        for i in range(9):
            x = (i-4)*.6
            detail.round(produce, x, 4.83, z, .235, .54, .053)
            detail.round(accent, x, 5.11, z, .14, .24, .025)
    if name=="farm":
        b(glass, 0, 5.13, 0, 5.84, 1.76, 5.34)
        for i in range(7):
            x = (i-3)*.97
            detail.box(linen, x, 6.02, 0, .062, .07, 5.43)
            for z in (-2.68,2.68):
                detail.box(linen, x, 5.12, z, .062, 1.81, .062)
    else:
        for x in (-1.8, 0, 1.8):
            detail.round(oak, x, 5.44, 0, .115, 1.8)
            detail.round(produce, x, 6.38, 0, .77, 1.05, .38)
            for i in range(10):
                detail.round(rust, x+.7*cos(i*.628), 6.1, .7*sin(i*.628), .095, .17, .064)
    for x in (-1.38,-.46,.46,1.38):
        f(accent, x, 1.32, -2.2, .86, .24, .92)
        for i in range(9):
            interior.round(brass if name=="farm" else rust, x+(i%3-1)*.25, 1.5, -2.45+i//3*.25, .115, .2, .06)


def build(name):
    cafe = name == "northstar"
    civic = name not in ("elm", "northstar")
    library = name == "library"
    shell, detail, interior = Batch(), Batch(), Batch()
    b, trim, f = shell.box, detail.box, interior.box
    wall = brick if cafe or library or name=="school" else stone
    b(stone, 0, .08, 0, 6.35, .16, 6.35)
    b(oak, 0, .17, 0, 6, .04, 6)
    b(wall, 0, 1.85, -3, 6, 3.4, .2)
    b(steel, 0, 3.53, 0, 6.55, .22, 6.58)
    b(linen, 0, 3.4, 0, 6, .08, 6)
    b(wall, 0, 3.02, 3, 6.2, .84, .2)
    b(teal if cafe or library else steel, 0, 3.03, 3.13, 3, .65, .12)
    if name in ("school","supermarket"):
        b(stone, 0, .08, 3.56, 1.7, .16, .88)
    elif civic:
        b(stone, 0, .08, 3.36, 1.7, .16, .38)
    else:
        b(stone, 0, .08, 4.52, 1.7, .16, 2.86)
    b(steel, 0, 2.57, 3.44, 6.34, .09, 1.14)
    for s in (-1, 1):
        b(wall, 3*s, 1.8, 0, .2, 3.4, 6)
        b(wall, 1.95*s, .45, 3, 2.3, .6, .2)
        b(glass, 1.91*s, 1.66, 3, 2.12, 1.84, .035)
        for x in (.81, 1.9, 2.97):
            b(steel, x*s, 1.38, 3, .1, 2.46, .22)
        for y in (.76, 2.19):
            trim(steel, s*1.9, y, 3, 2.14, .062, .12)
        trim(brass, .82*s, 1.42, 3.12, .04, 2.23, .035)
        trim(stone, 1.96*s, .72, 3.1, 2.19, .09, .37)
        b(wall, s*3, 3.82, 0, .19, .4, 6.15)
        b(wall, 0, 3.82, s*3, 6.2, .4, .18)
        trim(steel, 0, 4.04, s*3, 6.32, .07, .3)
        trim(steel, s*3, 4.04, 0, .29, .07, 5.75)
        for i in range(12):
            trim(oak, s*3.13, 1.86, -2.8+i*.16, .09, 3.08, .085)
        for i in range(4):
            trim(steel, s*3.13, .35+i*.86, 1.4, .08, .055, 3.15)
    for i in range(23):
        x = (i-11)*.27
        trim((teal if i % 2 else linen) if cafe else oak, x, 2.55, 3.44, .256, .14, 1.17)
    trim(brass, 0, 2.52, 4.04, 6.3, .05, .045)
    b(steel, -.8, 3.85, -.5, 3.4, .44, 2.7)
    b(glass, -.8, 4.1, -.5, 3.24, .08, 2.54)
    for i in range(7):
        trim(brass, -2.4+i*.533, 4.15, -.5, .042, .04, 2.6)
    for x in (1.52, 2.19):
        detail.round(steel, x, 4.08, -1.9, .19, .9)
        detail.round(steel, x, 4.54, -1.9, .28, .08)

    f(teal, 0, .205, .18, 2.56, .026, 3.4)
    for z in (-1.36, 1.72):
        f(brass, 0, .222, z, 2.56, .006, .03)
    f(oak, -2.2, .43, 0, 1.21, .45, 3.1)
    for z in (-1, 0, 1):
        f(rust if cafe else teal, -2.2, .74, z, 1.24, .25, .97)
        f(rust if cafe else teal, -2.72, 1.12, z, .24, .65, .97)
        f(linen, -2.48, 1.04, z, .19, .36, .52)
    f(oak, 2, .65, .5, 1.27, .94, 2.46)
    f(stone, 2, 1.18, .5, 1.45, .12, 2.58)
    for i in range(16):
        f(brass, 1.35, .68, -.65+i*.15, .04, .82, .034)
    for y in (1.83, 2.42):
        f(oak, 2.67, y, .42, .46, .065, 2.68)
        for i in range(12):
            f([teal, linen, rust, steel][i % 4], 2.62, y+.2, -.64+i*.18, .29, .33, .14)
    for x in (-1.65, 0, 1.65):
        interior.round(steel, x, 3.13, 0, .016, .48)
        interior.round(brass, x, 2.83, 0, .29, .23, .09)
        interior.round(lamp, x, 2.71, 0, .25, .03)
    for z in (() if civic else (-.3, .2, .7)):
        interior.round(linen, 1.68, 1.26, z, .15, .026)
        interior.round(linen, 1.68, 1.34, z, .056, .135, .09)
        interior.round(steel, 1.68, 1.41, z, .075, .01)
    if name in ("farm","orchard","factory"):
        production_hall(name, shell, detail, interior)
    elif name in ("hospital","school","supermarket","station"):
        service_hall(name, shell, detail, interior)
    elif civic:
        accent = teal if library else steel
        for s in (-1, 1):
            for i in range(3):
                trim(accent, s*(2.72+i*.15), 1.81, 3.23, .09, 3.24, .34)
            trim(brass, s*2.35, 3.04, 3.13, .48, .065, .08)
        b(accent, 0, 4.11, 0, 6.54, .17, 6.54)
        if library:
            for i in range(13):
                trim(oak, (i-6)*.48, 4.33, 0, .13, .28, 6.72)
            for x in (-1.32, 0, 1.32):
                f(oak, x, 1.49, -2.76, 1.3, 2.6, .18)
                for row in range(6):
                    y = .25+row*.42
                    f(oak, x, y, -2.48, 1.3, .045, .44)
                    for j in range(10):
                        h = .29+.06*sin(j*7+row*3+x)
                        f([teal, rust, stone, steel, brass][(j+row)%5],
                          x+(j-4.5)*.125, y+.025+h/2, -2.45, .112, h, .29)
            f(oak, 0, .98, -1.89, 3.8, .09, .52)
            for x in (-1.77, 1.77):
                f(steel, x, .58, -1.89, .08, .8, .45)
            for x in (-1, .62):
                f(linen, x, 1.05, -1.88, .52, .05, .34)
        else:
            b(steel, 0, 4.88, 0, 4.96, 1.44, 4.96)
            for s in (-1, 1):
                for i in range(6):
                    trim(teal, (i-2.5)*.8, 4.9, s*2.49, .74, 1.11, .04)
                    trim(teal, s*2.49, 4.9, (i-2.5)*.8, .04, 1.11, .74)
            b(stone, 0, 5.68, 0, 5.46, .17, 5.46)
            for x in (-1.44, -.48, .48, 1.44):
                f(steel, x, 1.45, -2.27, .89, 2.5, 1.16)
                for i in range(12):
                    f(teal, x, .4+i*.19, -1.68, .81, .15, .04)
                    f(lamp, x-.32, .4+i*.19, -1.65, .045, .04, .025)
        for z in (-.12, 1.12):
            f(steel, 1.87, 1.48, z, .08, .48, .09)
            f(steel, 1.87, 1.69, z, .08, .48, .79)
            f(teal, 1.82, 1.69, z, .025, .42, .72)
            f(steel, 1.48, 1.26, z, .22, .03, .54)
    elif cafe:
        f(teal, 0, .86, -2.5, 4.55, 1.35, .74)
        for x in (-1.45, 0, 1.45):
            interior.round(brass, x, .51, -1.97, .058, .63)
            interior.round(oak, x, .86, -1.97, .47, .09)
        f(steel, 2, 1.55, 1.28, .94, .64, .52)
        for z in (1.15, 1.41):
            interior.round(brass, 1.48, 1.61, z, .07, .13)
    else:
        f(oak, 0, .4, -2.25, 3.76, .41, 1.21)
        f(linen, 0, .71, -2.25, 3.7, .24, 1.18)
        f(teal, .64, .87, -2.25, 2.46, .105, 1.2)
        f(linen, -1.29, .94, -2.25, .76, .23, .91)
    if name not in ("station","school"):
        f(brass, 0, 2.26, -2.856, 2.6, 1.3, .05)
        f(teal, 0, 2.26, -2.82, 2.49, 1.19, .04)
        for i in range(21):
            height = .48 + .25*sin(i*.41) + .16*cos(i*.71)
            f(rust if i<11 else stone, (i-10)*.115, 1.7+height/2, -2.79, .083, height, .023)
    room_details(name, interior)
    for batch, group in [(shell, "Shell"), (detail, "Detail"), (interior, "Interior")]:
        batch.finish(group)
    target = output / (name+".glb")
    bpy.ops.export_scene.gltf(filepath=str(target), export_format='GLB', export_apply=True,
                              export_yup=True, export_image_format='AUTO')
    for obj in list(bpy.context.scene.objects):
        bpy.data.objects.remove(obj, do_unlink=True)


assets = ("elm", "northstar", "library", "office", "hospital", "school", "supermarket", "station",
          "farm", "orchard", "factory")
for asset in (sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else assets):
    if asset not in assets:
        raise ValueError(asset)
    build(asset)
