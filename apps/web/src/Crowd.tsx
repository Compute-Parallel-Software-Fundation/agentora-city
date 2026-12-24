import { useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import { Color, Object3D, Vector3, type Group, type InstancedMesh } from 'three';
import type { Activity, CityScene } from '../../backend/src/types';
import { gathering, walkAt, walkingRoute } from './motion';
import { FollowTarget } from './Walk';

type Appearance={skin:string;outfit:string;activity?:Activity};
const detailLimit=12;

export function Crowd({snapshot,localSkin,children}:{
  snapshot:CityScene;localSkin:string;children:(props:Appearance)=>ReactNode;
}) {
  const target=useContext(FollowTarget);
  const routes=useRef(new Map<string,ReturnType<typeof walkingRoute>>());
  const people=useMemo(()=>{
    const active=new Map(snapshot.activities.filter(a=>a.status!=='completed').map(a=>[a.agentId,a]));
    const destinations=new Map(snapshot.locations.map(l=>[l.id,l.position]));
    const groups=new Map<string,number>();
    const walking=new Map<string,ReturnType<typeof walkingRoute>>();
    const rows=snapshot.agents.flatMap(agent=>{
      const activity=active.get(agent.id);
      if (activity?.type==='ride') return [];
      const end=activity?.type==='walk' && destinations.get(activity.locationId);
      let route;
      if (end && activity) {
        try {
          route=routes.current.get(activity.id)??walkingRoute(agent.position,end);
          walking.set(activity.id,route);
        } catch(error) {
          console.error('Déplacement non affiché',error);
        }
      }
      const key=`${agent.position.x}:${agent.position.z}`;
      const index=groups.get(key)??0;
      if (!route) groups.set(key,index+1);
      const point=gathering(agent.position,route?0:index);
      const skin=agent.id==='maya'?'#b98767':agent.id==='leo'?'#d7ae83':agent.skin??localSkin;
      const outfit=agent.role==='Artist'?'#a43f4d':agent.role==='Explorer'?'#3c6f70':'#d49b45';
      return [{id:agent.id,appearance:{skin,outfit,activity},skin:new Color(skin),outfit:new Color(outfit),
        route,start:activity?Date.parse(activity.startTime):0,duration:(activity?.durationSeconds??0)*1000,
        position:new Vector3(point.x,.12,point.z),yaw:0}];
    });
    routes.current=walking;
    return rows;
  },[snapshot,localSkin]);
  const [near,setNear]=useState(()=>new Set(people.length<=detailLimit?people.map(p=>p.id):[]));
  const models=useRef(new Map<string,Group>());
  const batch=useRef<InstancedMesh>(null);
  const nextCheck=useRef(0);
  const part=useMemo(()=>new Object3D(),[]);
  const trousers=useMemo(()=>new Color('#20282a'),[]);
  useFrame(({camera,clock})=>{
    const mesh=batch.current;
    if (!mesh) return;
    const now=Date.now();
    let count=0;
    for (const p of people) {
      if (p.route) {
        const step=walkAt(p.route,(now-p.start)/p.duration);
        p.position.set(step.x,.12,step.z);
        p.yaw=step.yaw;
      }
      if (target?.id===p.id) {
        target.position.copy(p.position);
        target.yaw=p.route?p.yaw:Math.PI;
        target.bus=false;
      }
      const model=models.current.get(p.id);
      if (model) {
        model.position.copy(p.position);
        model.rotation.y=p.yaw;
        continue;
      }
      const draw=(offset:number,height:number,width:number,length:number,color:Color)=>{
        part.position.set(p.position.x+offset*Math.cos(p.yaw),p.position.y+height,p.position.z-offset*Math.sin(p.yaw));
        part.scale.set(width,length,width);
        part.updateMatrix();
        mesh.setMatrixAt(count,part.matrix);
        mesh.setColorAt(count++,color);
      };
      draw(0,1.62,.21,.24,p.skin);
      draw(0,1.04,.30,.48,p.outfit);
      for (const s of [-1,1]) {
        draw(s*.30,1,.095,.37,p.outfit);
        draw(s*.13,.38,.12,.39,trousers);
      }
    }
    mesh.count=count;
    mesh.instanceMatrix.needsUpdate=true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate=true;
    if (clock.elapsedTime<nextCheck.current) return;
    nextCheck.current=clock.elapsedTime+.25;
    const nearest=people.map(p=>({id:p.id,d:p.id===target?.id?-1:camera.position.distanceToSquared(p.position)}))
      .filter(p=>people.length<=detailLimit || p.d<(24*camera.zoom)**2)
      .sort((a,b)=>a.d-b.d).slice(0,detailLimit);
    if (nearest.length!==near.size || nearest.some(p=>!near.has(p.id)))
      setNear(new Set(nearest.map(p=>p.id)));
  },-1);
  return <>
    <instancedMesh ref={batch} args={[undefined,undefined,Math.max(1,people.length*6)]} frustumCulled={false}>
      <sphereGeometry args={[1,8,6]}/><meshStandardMaterial/>
    </instancedMesh>
    {people.filter(p=>near.has(p.id)).map(p=><group key={p.id} ref={node=>{
      if (node) models.current.set(p.id,node); else models.current.delete(p.id);
    }}>{children(p.appearance)}</group>)}
  </>;
}
