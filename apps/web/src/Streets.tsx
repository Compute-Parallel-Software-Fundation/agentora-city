import { useLanguage } from './Language';
import { Component, memo, Suspense, useEffect, useMemo, type ReactNode } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import { AnimationMixer, CanvasTexture, Mesh, MeshStandardMaterial, Shape, SRGBColorSpace } from 'three';
import type { Pose } from './motion';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

import { blueprints, houses, towers, type Build } from '../../backend/src/district';
import { products, type FoodStock, type SupplyBoard } from '../../backend/src/types';

function texture(label?:string) {
  const canvas = document.createElement('canvas');
  canvas.width=512;
  canvas.height=label ? 96 : 1024;
  const ctx=canvas.getContext('2d')!;
  ctx.fillStyle='#233543';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  if (label) {
    ctx.textAlign='center';
    ctx.fillStyle='#fff0bf';
    ctx.font='bold 46px sans-serif';
    ctx.fillText(label,256,64,492);
  } else {
    for(let y=0;y<8;y++) for(let x=0;x<6;x++) {
      const px=x*85+4, py=y*128+6;
      const glass=ctx.createLinearGradient(px,py,px+32,py+110);
      const warm=(x*3+y*5)%11===0;
      glass.addColorStop(0,warm?'#fff2cc':'#b2d2dd');
      glass.addColorStop(.55,warm?'#eab777':'#658999');
      glass.addColorStop(1,warm?'#97715e':'#26465a');
      ctx.fillStyle=glass;
      ctx.fillRect(px,py,77,101);
      ctx.fillStyle='#172d40';
      ctx.fillRect(px+37,py,3,101);
      ctx.fillRect(px,py+24,77,3);
      ctx.fillStyle='#c3c2bd';
      ctx.fillRect(px-4,py+103,85,12);
    }
  }
  const map=new CanvasTexture(canvas);
  map.colorSpace=SRGBColorSpace;
  map.anisotropy=4;
  return map;
}

function surface(material:'brick'|'floor'|'tile') {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=512;
  const ctx=canvas.getContext('2d')!;
  const width=material==='floor'?160:material==='brick'?58:36;
  const height=material==='floor'?24:material==='brick'?22:32;
  ctx.fillStyle=material==='brick'?'#c1b6a4':'#4c3627';
  ctx.fillRect(0,0,512,512);
  for(let y=0;y<512;y+=height) for(let x=-(y/height%2)*width/2;x<512;x+=width){
    const light=Math.round(Math.sin(x*41+y)*6);
    ctx.fillStyle=material==='brick'?`hsl(16 35% ${54+light}%)`:material==='floor'?`hsl(29 40% ${55+light}%)`:`hsl(15 36% ${30+light}%)`;
    ctx.fillRect(x,y,width-1,height-1);
    ctx.fillStyle='#ffffff20';
    ctx.fillRect(x,y,width,1);
    for(let n=0;n<10;n++){
      ctx.fillStyle='#1c100915';
      ctx.fillRect(x+(n*13)%width,y+(n*17)%height,material==='floor'?38:5,1);
    }
  }
  const map=new CanvasTexture(canvas);
  map.colorSpace=SRGBColorSpace;
  map.anisotropy=8;
  return map;
}

function Block({at,size,tint}:{at:[number,number,number];size:[number,number,number];tint:string}) {
  return <mesh position={at} castShadow receiveShadow><boxGeometry args={size}/><meshStandardMaterial color={tint}/></mesh>;
}

function House({house}:{house:typeof houses[number]}) {
  const { t } = useLanguage();
  const sign=useMemo(()=>texture(t(house.title)),[house,t]);
  const surfaces=useMemo(()=>({floor:surface('floor'),brick:surface('brick'),tile:surface('tile')}),[]);
  useEffect(()=>()=>sign.dispose(),[sign]);
  useEffect(()=>()=>Object.values(surfaces).forEach(map=>map.dispose()),[surfaces]);
  const gable=useMemo(()=>{
    const shape=new Shape();
    shape.moveTo(-3,0);shape.lineTo(0,1.16);shape.lineTo(3,0);shape.closePath();
    return shape;
  },[]);
  const wood='#754630', trim='#34444c';
  return <group position={[house.x,0,house.z]}>
    <mesh position={[0,.09,0]} receiveShadow><boxGeometry args={[6.4,.18,6.6]}/><meshStandardMaterial map={surfaces.floor}/></mesh>
    <Block at={[0,1.65,-3]} size={[6,3.3,.18]} tint={house.wall}/>
    <Block at={[0,2.89,3]} size={[6,.82,.18]} tint={house.wall}/>
    <Block at={[0,3.34,0]} size={[6,.15,6]} tint="#fff2d7"/>
    {[-1,1].map(s=><group key={s}>
      <mesh position={[s*3,1.65,0]} castShadow receiveShadow><boxGeometry args={[.18,3.3,6.15]}/><meshStandardMaterial map={surfaces.brick}/></mesh>
      <mesh position={[s*1.9,.55,3]} castShadow receiveShadow><boxGeometry args={[2.2,1.1,.18]}/><meshStandardMaterial map={surfaces.brick}/></mesh>
      {[-.93,.93].map(dx=><Block key={dx} at={[s*1.9+dx,1.8,3]} size={[.34,1.5,.18]} tint={house.wall}/>)}
      <mesh position={[s*1.9,1.8,3]}><boxGeometry args={[1.56,1.4,.04]}/><meshStandardMaterial color="#72a9ce" transparent opacity={.32}/></mesh>
      <Block at={[s*1.9,1.8,3]} size={[.06,1.4,.22]} tint={trim}/>
      <Block at={[s*1.9,1.1,3]} size={[1.7,.1,.34]} tint={trim}/>
      <Block at={[s*.81,1.25,3]} size={[.1,2.5,.26]} tint={wood}/>
      <mesh position={[0,4.05,s*1.65]} rotation={[s*.37,0,0]} castShadow>
        <boxGeometry args={[6.7,.22,3.7]}/><meshStandardMaterial map={surfaces.tile}/>
      </mesh>
      <mesh position={[s*3.02,3.31,0]} rotation={[0,s*Math.PI/2,0]}><shapeGeometry args={[gable]}/><meshStandardMaterial color={wood} side={2}/></mesh>
      <Block at={[s*1.91,.89,3.32]} size={[1.45,.32,.35]} tint={wood}/>
      {[-.48,0,.48].map(dx=><mesh key={dx} position={[s*1.91+dx,1.13,3.32]} scale={[1,.77,.65]} castShadow>
        <dodecahedronGeometry args={[.31,1]}/><meshStandardMaterial color={dx===0?'#527b31':'#355d35'}/>
      </mesh>)}
    </group>)}
    <Block at={[0,2.5,3.4]} size={[2.4,.12,1.05]} tint={trim}/>
    <mesh position={[0,2.9,3.13]}><planeGeometry args={[2.7,.5]}/><meshBasicMaterial map={sign}/></mesh>
    <Block at={[0,.065,4.6]} size={[1.7,.13,3]} tint="#dbcdb9"/>
    <Block at={[0,.2,0]} size={[2.6,.04,3.25]} tint="#5c8e92"/>
    <Block at={[-2.4,.66,0]} size={[.95,.98,3]} tint="#234554"/>
    <Block at={[-2.05,.61,0]} size={[.85,.46,2.8]} tint="#578596"/>
    <Block at={[1.95,.66,.5]} size={[1.1,.94,2.4]} tint={wood}/>
    <Block at={[1.95,1.17,.5]} size={[1.25,.11,2.5]} tint="#fff4da"/>
    {[-.3,.3,.9].map(z=><mesh key={z} position={[1.8,1.33,z]}>
      <cylinderGeometry args={[.085,.065,.2,16]}/><meshStandardMaterial color="#ded1bf"/>
    </mesh>)}
    <Block at={[2.67,1.93,0]} size={[.45,.08,2.35]} tint={wood}/>
    {Array.from({length:10},(_,i)=><Block key={i} at={[2.68,2.16,i*.16-.86]} size={[.28,.38,.14]} tint={['#b75a3e','#204154','#b9a77b'][i%3]}/>)}
    <Block at={[0,1.93,-2.88]} size={[2.6,1.35,.09]} tint={wood}/>
    <Block at={[0,1.93,-2.81]} size={[2.38,1.15,.1]} tint="#276079"/>
    <mesh position={[.52,2.13,-2.74]}><circleGeometry args={[.24,32]}/><meshBasicMaterial color="#ffbd68"/></mesh>
    <Block at={[0,.4,-2.28]} size={[3.8,.44,1.13]} tint={wood}/>
    <Block at={[0,.72,-2.28]} size={[3.7,.24,1.12]} tint={house.public?'#36726a':'#f1e9d4'}/>
    {house.public ? <Block at={[0,1.06,-2.74]} size={[3.7,.66,.18]} tint="#36726a"/> : <>
      <Block at={[-1.3,.94,-2.28]} size={[.63,.2,.89]} tint="#fff7ec"/>
      <Block at={[.62,.88,-2.28]} size={[2.48,.16,1.15]} tint="#64879a"/>
    </>}
    <pointLight position={[0,2.8,0]} intensity={8} distance={6} color="#ffcf95"/>
    <mesh position={[0,3,0]}><sphereGeometry args={[.2]}/><meshBasicMaterial color="#fff2cb"/></mesh>
  </group>;
}

type HouseSpec = typeof houses[number];

function Worksite({house,build}:{house:HouseSpec;build?:Build}) {
  const done=build?.completed??0;
  const base=done>=3;
  return <group position={[house.x,0,house.z]}>
    <Block at={[0,.06,0]} size={[6.3,.12,6.3]} tint="#917451"/>
    {base && <Block at={[0,.21,0]} size={[6,.3,6]} tint="#a6a6a0"/>}
    {[-1,1].map(s=><group key={s}>
      {[-1,1].map(t=><Block key={t} at={[s*2.9,done>=4?1.9:.6,t*2.9]}
        size={done>=4?[.24,3.2,.24]:[.1,1,.1]} tint={done>=4?'#90562d':'#faf4ce'}/>)}
      {done>=4 && <>
        <Block at={[0,3.5,s*2.9]} size={[6.1,.25,.23]} tint="#cc8546"/>
        <Block at={[s*2.9,3.5,0]} size={[.23,.25,5.6]} tint="#cc8546"/>
      </>}
    </group>)}
    {done>=1 && done<4 && [0,1,2,3].map(i=><Block key={i} at={[-1.8,(base ? .48 : .24)+i*.23,0]}
      size={[.85,.2,4.6]} tint="#d59758"/>)}
    {done===2 && [0,1,2,3,4,5].map(i=><Block key={i} at={[1.7,.31+Math.floor(i/2)*.4,(i%2)*.84-.42]}
      size={[1.2,.38,.8]} tint="#c9c2b7"/>)}
    {[0,1,2,3,4,5].map(i=><Block key={i} at={[i-2.5,.86,3.08]} size={[1,.28,.12]}
      tint={i%2?'#fff3d0':'#f06b24'}/>)}
  </group>;
}

class AssetBoundary extends Component<{name:string;fallback:ReactNode;children:ReactNode}> {
  state = {failed:false};
  static getDerivedStateFromError() { return {failed:true}; }
  componentDidCatch(error:Error) {
    console.error(`Modèle indisponible : ${this.props.name}, géométrie de secours activée`,error);
  }
  render() { return this.state.failed ? this.props.fallback : <Suspense fallback={this.props.fallback}>{this.props.children}</Suspense>; }
}

type ModelProps = {name:'coupe'|'resident'|'avenue'|'terraces'|'bus'|'express'|'boulevard'|'grove';color?:string;skin?:string;pose?:Pose};

function AvenueModel({name,color,skin,pose}:ModelProps) {
  const {scene,animations} = useLoader(GLTFLoader,`/genesis/${name}.glb`);
  const {model,materials} = useMemo(()=>{
    const model = scene.clone();
    const materials:MeshStandardMaterial[] = [];
    model.traverse(child=>{
      if (!(child instanceof Mesh)) return;
      child.castShadow = child.receiveShadow = true;
      const source = child.material;
      if (!(source instanceof MeshStandardMaterial)) return;
      const slot = source.name.replace(/\.\d+$/,'');
      const tint = slot==='AVW Skin' ? skin :
        slot==='AVW Canvas' || slot==='AVW Carmine' ? color : undefined;
      if (!tint) return;
      const copy = source.clone();
      copy.color.set(tint);
      materials.push(copy);
      child.material = copy;
    });
    return {model,materials};
  },[scene,color,skin]);
  const mixer=useMemo(()=>name==='resident'?new AnimationMixer(model):null,[name,model]);
  const clip=animations.find(a=>a.name===(pose??'Idle'));
  if(mixer && !clip) throw new Error(`Animation absente : ${pose??'Idle'}`);
  useEffect(()=>{
    if(!mixer || !clip) return;
    const action=mixer.clipAction(clip);
    action.timeScale=clip.name==='Idle' || clip.name==='Sleep' ? .26 : clip.name==='Walk' ? 1.25 : .72;
    action.reset().fadeIn(.16).play();
    return ()=>{ action.fadeOut(.16); };
  },[mixer,clip]);
  useFrame((_,dt)=>mixer?.update(dt));
  useEffect(()=>()=>{mixer?.stopAllAction();mixer?.uncacheRoot(model);},[model,mixer]);
  useEffect(()=>()=>materials.forEach(m=>m.dispose()),[materials]);
  return <primitive object={model} dispose={null}/>;
}

export function AvenueAsset({children,...props}:ModelProps & {children:ReactNode}) {
  return <AssetBoundary name={props.name} fallback={children}><AvenueModel {...props}/></AssetBoundary>;
}

function StockSign({quantity}:{quantity:number}) {
  const { t } = useLanguage();
  const map=useMemo(()=>texture(quantity ? `${t("STOCK :")} ${quantity}` : t("RUPTURE")),[quantity,t]);
  useEffect(()=>()=>map.dispose(),[map]);
  return <mesh position={[1.91,1.58,3.14]}>
    <planeGeometry args={[1.65,.34]}/><meshBasicMaterial map={map}/>
  </mesh>;
}

function Building({house,quantity}:{house:HouseSpec;quantity?:number}) {
  const { t } = useLanguage();
  const asset=house.id==='atelier'?'factory':house.id==='cafe'?'northstar':house.id==='south'?'station':house.public?house.id:'elm';
  const {scene} = useLoader(GLTFLoader,`/genesis/${asset}.glb`);
  const {model,detail,interior} = useMemo(()=>{
    const model = scene.clone();
    const detail = model.getObjectByName('Detail');
    const interior = model.getObjectByName('Interior');
    if (!detail || !interior || !model.getObjectByName('Shell')) throw new Error('Groupes GLB incomplets');
    model.traverse(child=>{
      if (child instanceof Mesh) {
        child.castShadow = !child.material.transparent;
        child.receiveShadow = true;
      }
    });
    return {model,detail,interior};
  },[scene]);
  const sign = useMemo(()=>texture(t(house.title)),[house,t]);
  useEffect(()=>()=>sign.dispose(),[sign]);
  useFrame(({camera})=>{
    const distance = Math.hypot(camera.position.x-house.x,camera.position.y,camera.position.z-house.z)/camera.zoom;
    detail.visible = distance<42;
    interior.visible = distance<22;
  });
  return <group position={[house.x,0,house.z]}>
    <primitive object={model} dispose={null}/>
    <mesh position={[0,3.03,3.2]}><planeGeometry args={[2.88,.54]}/><meshBasicMaterial map={sign}/></mesh>
    {quantity!==undefined && <StockSign quantity={quantity}/>}
    <pointLight position={[0,2.55,0]} intensity={11} distance={6} color="#ffcf95"/>
  </group>;
}

export const Streets=memo(function Streets({stock,industry,builds}:{stock?:FoodStock;industry?:SupplyBoard;builds?:Build[]}){
  function quantity(id:string) {
    if (id==='cafe' || id==='supermarket') return stock?.[id];
    const product=products.find(p=>p.sites[2]===id);
    if (product) return industry?.orders.filter(o=>o.product===product.id && o.delivered).length;
  }
  const facade=useMemo(()=>texture(),[]);
  useEffect(()=>()=>facade.dispose(),[facade]);
  return <>
    {houses.map(h=>{
      const build=builds?.find(b=>b.id===h.id);
      if (blueprints.some(b=>b.id===h.id) && build?.stage!=='open')
        return <Worksite key={h.id} house={h} build={build}/>;
      return <AssetBoundary key={h.id} name={h.title} fallback={<House house={h}/>}>
        <Building house={h} quantity={quantity(h.id)}/>
      </AssetBoundary>;
    })}
    {towers.map(([x,z,w,h],i)=><group key={i} position={[x,0,z]} scale={[w/8,h/16,1]}>
      <AvenueAsset name="terraces">
      <group scale={[8/w,16/h,1]}>
      <mesh position={[0,h/2,0]} castShadow receiveShadow><boxGeometry args={[w,h,7]}/><meshStandardMaterial map={facade} roughness={.35}/></mesh>
      <Block at={[0,h+.1,0]} size={[w+.4,.3,7.4]} tint="#c6c9c6"/>
      <Block at={[0,h+.75,-1]} size={[w*.55,1.3,3.5]} tint="#75818a"/>
      <Block at={[0,2.7,4]} size={[4,.19,1.8]} tint="#304759"/>
      <Block at={[0,1.28,3.55]} size={[2.6,2.55,.15]} tint="#233542"/>
      </group>
      </AvenueAsset>
    </group>)}
    {Array.from({length:48},(_,i)=>{
      const a=i*2.4,r=44+i%5*6,h=7+(i*17)%27;
      return <mesh key={i} position={[r*Math.cos(a),h/2,r*Math.sin(a)]}>
        <boxGeometry args={[7,h,8]}/><meshStandardMaterial map={facade} color={i%2?'#c0d6dd':'#d2bca7'}/>
      </mesh>;
    })}
    {[-16,0,16].map(z=><group key={z}>
      {[-3,3].map(d=><Block key={d} at={[0,.055,z+d]} size={[70,.11,.85]} tint="#ccc8bd"/>)}
      {[-12,0,12].map(x=><group key={x} position={[x,0,z]}>
        {[-1.6,-.8,0,.8,1.6].map(n=><mesh key={n} position={[n,.087,3]}><boxGeometry args={[.43,.01,1.2]}/><meshStandardMaterial color="#eee9d5"/></mesh>)}
      </group>)}
    </group>)}
    {[-15,15].map(x=>[-12,-4,4,12].map(z=><group key={`${x}:${z}`} position={[x,0,z]}>
      <Block at={[0,1.8,0]} size={[.1,3.6,.1]} tint="#23323b"/>
      <Block at={[-Math.sign(x)*.6,3.6,0]} size={[1.3,.1,.25]} tint="#23323b"/>
      <mesh position={[-Math.sign(x),3.51,0]}><boxGeometry args={[.6,.1,.24]}/><meshBasicMaterial color="#fff5cc"/></mesh>
    </group>))}
  </>;
});
