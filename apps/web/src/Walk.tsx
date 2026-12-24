import { useLanguage } from './Language';
import { createContext, useContext, useEffect, useMemo, useRef, type RefObject } from 'react';
import { Vector3 } from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { blueprints, houses, passable, type Build } from '../../backend/src/district';
import type { WorldSnapshot } from '../../backend/src/types';

export type Visit = {x:number; z:number};
type Controls = {input:RefObject<Set<string>>};
type Navigate = (point?:Visit)=>void;

export const FollowTarget=createContext<{id:string;position:Vector3;yaw:number;bus:boolean}|null>(null);

export function FollowCamera({exit}:{exit:Navigate}) {
  const target=useContext(FollowTarget);
  const desired=useMemo(()=>new Vector3(),[]);
  const direction=useRef<number|undefined>(undefined);
  useEffect(()=>{
    const escape=(event:KeyboardEvent)=>{if (event.key==='Escape') exit();};
    window.addEventListener('keydown',escape);
    return ()=>window.removeEventListener('keydown',escape);
  },[exit]);
  useFrame(({camera},dt)=>{
    if (!target) return;
    const {position,yaw,bus}=target;
    const previous=direction.current??yaw;
    const turn=Math.atan2(Math.sin(yaw-previous),Math.cos(yaw-previous));
    const angle=previous+turn*(1-Math.exp(-6*dt));
    direction.current=angle;
    const dx=Math.sin(angle),dz=Math.cos(angle);
    let distance=bus?10:5;
    if (!bus) {
      for (let d=.5;d<=distance;d+=.25) {
        if (!passable(position.x-d*dx,position.z-d*dz)) {
          distance=Math.max(.5,d-.25);
          break;
        }
      }
    }
    desired.set(position.x-distance*dx,bus?7:3.6,position.z-distance*dz);
    camera.position.copy(desired);
    camera.lookAt(position.x,bus?1.4:1.05,position.z);
  });
  return null;
}

export const streetView = (h:typeof houses[number])=>({x:h.door.x,z:h.door.z+(blueprints.some(b=>b.id===h.id)?2.5:5.2)});

export function WalkCamera({visit,input,exit,builds}:Controls & {visit:Visit;exit:Navigate;builds?:Build[]}) {
  const { t } = useLanguage();
  const clearPath=(x:number,z:number)=>passable(x,z) && !blueprints.some(b=>
    Math.abs(x-b.x)<3.28 && Math.abs(z-b.z)<3.28 && !builds?.some(p=>p.id===b.id && p.stage==='open'));
  const {camera,gl}=useThree();
  const view=useRef({yaw:0,pitch:0});
  useEffect(()=>{
    camera.position.set(visit.x,1.78,visit.z);
    view.current={yaw:0,pitch:0};
    if ('fov' in camera) {camera.fov=72;camera.updateProjectionMatrix();}
    const canvas=gl.domElement;
    const keys=input.current;
    const clear=()=>keys.clear();
    const down=(e:KeyboardEvent)=>{
      if (e.key==='Escape') exit();
      const key=e.key.toLowerCase();
      if (['w','a','s','d','z','q','arrowleft','arrowright','arrowup','arrowdown'].includes(key)) {
        e.preventDefault();
        keys.add(key);
      }
    };
    const up=(e:KeyboardEvent)=>keys.delete(e.key.toLowerCase());
    const start=(e:PointerEvent)=>canvas.setPointerCapture(e.pointerId);
    const turn=(e:PointerEvent)=>{
      if(!canvas.hasPointerCapture(e.pointerId)) return;
      view.current.yaw-=e.movementX*.004;
      view.current.pitch=Math.max(-1.25,Math.min(1.25,view.current.pitch-e.movementY*.004));
    };
    window.addEventListener('keydown',down);
    window.addEventListener('keyup',up);
    window.addEventListener('blur',clear);
    canvas.addEventListener('pointerdown',start);
    canvas.addEventListener('pointermove',turn);
    return ()=>{
      clear();
      canvas.removeAttribute('aria-label');
      if ('fov' in camera) {camera.fov=45;camera.updateProjectionMatrix();}
      window.removeEventListener('keydown',down);
      window.removeEventListener('keyup',up);
      window.removeEventListener('blur',clear);
      canvas.removeEventListener('pointerdown',start);
      canvas.removeEventListener('pointermove',turn);
    };
  },[camera,gl,visit,input,exit]);
  useFrame((_,delta)=>{
    const key=(...letters:string[])=>Number(letters.some(k=>input.current.has(k)));
    const dt=Math.min(delta,.05);
    view.current.yaw+=(key('arrowleft')-key('arrowright'))*dt*1.85;
    const {yaw,pitch}=view.current;
    camera.rotation.set(pitch,yaw,0,'YXZ');
    const f=key('z','w','arrowup')-key('s','arrowdown'), side=key('d')-key('q','a');
    const step=dt*3.8/Math.max(1,Math.hypot(f,side));
    const p=camera.position;
    const x=p.x+step*(side*Math.cos(yaw)-f*Math.sin(yaw));
    const z=p.z-step*(side*Math.sin(yaw)+f*Math.cos(yaw));
    if(clearPath(x,p.z)) p.x=x;
    if(clearPath(p.x,z)) p.z=z;
    const interior=houses.find(h=>Math.abs(h.x-p.x)<3 && Math.abs(h.z-p.z)<3);
    const label=`${t("Visite :")} ${t(interior?.title) || t("Extérieur")}`;
    if (gl.domElement.getAttribute('aria-label')!==label) gl.domElement.setAttribute('aria-label',label);
  });
  return null;
}

export function WalkPanel({input,setVisit,parcels,follow}:Controls & {setVisit:Navigate;parcels:WorldSnapshot['parcels'];follow?:()=>void}) {
  const { t } = useLanguage();
  return <>
    <div className="walk-tools">
      <b>{t("Visite libre · VR simulée")}</b>
      {follow && <button className="primary" onClick={follow}>{t("Suivre mon agent")}</button>}
      <span>{t("ZQSD / WASD · Glisser pour regarder · Échap pour sortir")}</span>
      <div>
        <button onClick={()=>setVisit({x:3,z:12})}>{t("Place")}</button>
        {houses.map(h=>{
          const lot = parcels.find(p=>p.buildingId===h.id);
          if (blueprints.some(b=>b.id===h.id) && lot?.stage!=='open')
            return <button key={h.id} onClick={()=>setVisit(streetView(h))}>{t(h.title)}<small>{t("Chantier · vue extérieure")}</small></button>;
          return <button key={h.id} onClick={()=>setVisit(streetView(h))}>{t(h.title)}
            {lot && <small>{lot.ownership==='public'?'Public':lot.ownership==='municipal'?'Municipal':lot.ownership==='owned'?t("Votre bien"):
              lot.ownership==='available' && 'price' in lot?`${lot.price} AIC`:t("Privé")} · {lot.occupants} {h.public?t("sur place"):t("logé(s)")}</small>}
          </button>;
        })}
      </div>
      <span>{t("Intérieurs visitables · Les tours sont des décors")}</span>
    </div>
    <button className="visit-start" onClick={()=>setVisit()}>{t("Quitter la visite")}</button>
    <div className="walk-pad">
      {['arrowleft','arrowup','arrowdown','arrowright'].map((key,i)=><button key={key}
        aria-label={[t("Tourner à gauche"),t("Avancer"),t("Reculer"),t("Tourner à droite")][i]}
        onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);input.current.add(key);}}
        onLostPointerCapture={()=>input.current.delete(key)}>{['↶','↑','↓','↷'][i]}</button>)}
    </div>
  </>;
}
