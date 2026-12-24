import { useLanguage, type Translator } from './Language';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Group, Vector3 } from 'three';
import type { CityScene, Municipality } from '../../backend/src/types';
import type { ReactNode } from 'react';
import { FollowCamera, FollowTarget, WalkCamera, WalkPanel, streetView, type Visit } from './Walk';
import { activityLabel } from './motion';
import { blueprints, buildJobs, houses, sitesV1, type Build } from '../../backend/src/district';

const stages:Record<string,string> = {planned:'Projet',foundation:'Fondations',structure:'Structure',facade:'Façade',open:'Ouvert'};
const sites = sitesV1;
type Site = typeof sitesV1[number];
const districts = [
  ...houses.filter(h=>h.id==='office').map(({id,x,z})=>({kind:id,title:'Mairie',x,z})),
  ...blueprints.map(({id,title,x,z})=>({kind:id,title,x,z})),
  {kind:'fields',title:'Ferme et verger',x:-24,z:32},
  {kind:'factory',title:'Halles',x:-12,z:32},
  {kind:'tilleuls',title:'Tilleuls',x:0,z:32},
  {kind:'south',title:'Gare du Sud',x:12,z:32},
  {kind:'rives',title:'Rives',x:24,z:32},
];
type Focus = Pick<Site,'kind'|'title'|'x'|'z'>;

const minZoom = 50;
const maxZoom = 200;

function Camera({ site, zoom, setZoom }: {site?: Focus; zoom:number; setZoom:React.Dispatch<React.SetStateAction<number>>}) {
  const target = useRef(new Vector3());
  const canvas = useThree(s => s.gl.domElement);
  const camera = useThree(s => s.camera);
  useEffect(() => {
    function wheel(event: WheelEvent) {
      if (event.ctrlKey || event.metaKey || !event.deltaY) return;
      event.preventDefault();
      const delta = event.deltaMode === 0 ? event.deltaY : Math.sign(event.deltaY)*100;
      setZoom(value => Math.max(minZoom, Math.min(maxZoom, value - delta/10)));
    }
    canvas.addEventListener('wheel', wheel, {passive:false});
    return () => {
      canvas.removeEventListener('wheel', wheel);
      camera.zoom = 1;
      camera.updateProjectionMatrix();
    };
  }, [canvas, camera, setZoom]);
  const size = useThree(s => s.size);
  const scale = Math.max(1, 1.2 * size.height / size.width);
  const position = site ? new Vector3(site.x + 3 * scale, 12 * scale, site.z + (site.z < 0 ? -14 : 14) * scale)
    : new Vector3(7, 61, 59).multiplyScalar(scale);
  const focus = site ? new Vector3(site.x, 3, site.z) : new Vector3(0, 1, 11);
  useFrame((_, dt) => {
    const speed = 1 - Math.exp(-6 * dt);
    const difference = zoom/100 - camera.zoom;
    if (difference !== 0) {
      camera.zoom += Math.abs(difference)<.001 ? difference : difference*speed;
      camera.updateProjectionMatrix();
    }
    target.current.lerp(focus, speed);
    camera.position.lerp(position, speed);
    camera.lookAt(target.current);
  });
  return null;
}

function Project({ site, count, archived=false }: {site:Site;count:number;archived?:boolean}) {
  const group = useRef<Group>(null);
  const {kind, color} = site;
  const height = 1.2 + 8 * count / (count + 6);
  const floors = Math.ceil(height / 1.4);
  useFrame((_, dt) => {
    if (!archived && group.current) group.current.scale.y += (1 - group.current.scale.y) * (1 - Math.exp(-4 * dt));
  });
  const wide = kind === 'relay' ? 1.6 : 5;
  return <group position={[site.x, .28, site.z]}>
    <mesh receiveShadow><boxGeometry args={[wide+.6,.35,wide+.6]}/><meshStandardMaterial color="#47556b"/></mesh>
    {count > 0 && <group ref={group} key={count} scale={[1,archived?1:.04,1]}>
      {kind === 'solar' ? Array.from({length:Math.min(count,16)}, (_,i) =>
        <group key={i} position={[(i%4-1.5)*1.3,.2,(Math.floor(i/4)-1.5)*1.3]}>
          <mesh position={[0,height/5,0]}><cylinderGeometry args={[.08,.11,height/2.5]}/><meshStandardMaterial color="#a2b9da"/></mesh>
          <group position={[0,height/2.5,0]} rotation={[.55,0,0]}>
            <mesh castShadow><boxGeometry args={[1.24,.12,1.24]}/><meshStandardMaterial color="#12259c" emissive="#123aae"/></mesh>
            {[0,1].map(axis => <mesh key={axis} position={[0,.07,0]} rotation={[0,axis*Math.PI/2,0]}><boxGeometry args={[1.2,.02,.03]}/><meshBasicMaterial color={color}/></mesh>)}
          </group>
        </group>)
        : kind === 'create' ? <group position={[0,height/2+.4,0]}>
          <mesh castShadow scale={[1,height/4,1]} rotation={[0,count*.35,0]}><torusKnotGeometry args={[1.35,.25,100,12,2,3]}/><meshStandardMaterial color={color} metalness={.45} emissive="#bf4600"/></mesh>
          <mesh rotation={[Math.PI/2,0,0]}><torusGeometry args={[2.35,.06,8,48]}/><meshBasicMaterial color={color}/></mesh>
        </group>
        : kind === 'work' ? Array.from({length:Math.min(count,9)},(_,i) =>
          <group key={i} position={[(i%3-1)*1.6,0,(Math.floor(i/3)-1)*1.6]}>
            <mesh position={[0,height/4,0]}><cylinderGeometry args={[.12,.21,height/2]}/><meshStandardMaterial color="#743d26"/></mesh>
            <mesh position={[0,height/2,0]} castShadow><dodecahedronGeometry args={[1,1]}/><meshStandardMaterial color="#40b675"/></mesh>
          </group>)
        : <>
          <mesh position={[0,height/2,0]} castShadow><boxGeometry args={[wide,height,wide]}/><meshStandardMaterial color={kind === 'home' ? '#806857' : '#16243b'}/></mesh>
          {Array.from({length:floors},(_,i) => <mesh key={i} position={[0,(i+.8)*height/floors,0]}>
            <boxGeometry args={[wide+.06,.29,wide+.06]}/><meshBasicMaterial color={color}/>
          </mesh>)}
          {kind === 'home' && Array.from({length:5},(_,i) => <mesh key={i} position={[i-2,height/2,2.55]}><boxGeometry args={[.25,height,.16]}/><meshStandardMaterial color="#453e40"/></mesh>)}
          {kind === 'mine' && <mesh position={[0,height+1.4,0]} rotation={[0,count*.3,0]}><octahedronGeometry args={[1.5]}/><meshStandardMaterial color={color} emissive="#792bb8"/></mesh>}
          {kind === 'relay' && <group position={[0,height,0]}>
            <mesh position={[0,1,0]}><cylinderGeometry args={[.08,.22,2]}/><meshStandardMaterial color="#213850"/></mesh>
            {[1,1.6,2.2].map(y => <mesh key={y} position={[0,y,0]} rotation={[Math.PI/2,0,0]}><torusGeometry args={[y*.78,.09,8,40]}/><meshBasicMaterial color={color}/></mesh>)}
          </group>}
        </>}
    </group>}
  </group>;
}

function ArchiveCamera({progress}:{progress:number}) {
  const {camera,size,invalidate} = useThree();
  useLayoutEffect(()=>{
    const angle = .35+progress*1.3;
    const radius = (22-3*progress)*Math.max(1,size.height/size.width);
    camera.position.set(radius*Math.sin(angle),8-progress*3,radius*Math.cos(angle));
    camera.lookAt(0,0,0);
    invalidate();
  },[camera,size,progress,invalidate]);
  return null;
}

export function ArchivedProject({kind,count,progress}:{kind:string;count:number;progress:number}) {
  const { t } = useLanguage();
  const site = sitesV1.find(s=>s.kind===kind);
  if (!site) return null;
  const focus = kind==='solar' || kind==='work' ? 2 : kind==='create' ? 4 : 6;
  return <Canvas frameloop="demand" dpr={[1,1.5]} camera={{position:[0,8,17],fov:45}}
    fallback={<p>{t("Vue 3D indisponible ·")} {t(site.title)} · {count} contributions</p>}>
    <ArchiveCamera progress={progress}/>
    <hemisphereLight intensity={1.6} color="#deefff" groundColor="#535a80"/>
    <directionalLight position={[7,10,5]} intensity={2.2}/>
    <group position={[0,-focus,0]}>
      <mesh position={[0,-.15,0]}><cylinderGeometry args={[5,4.7,.5,64]}/><meshStandardMaterial color="#162942"/></mesh>
      <mesh rotation={[-Math.PI/2,0,0]} position={[0,.12,0]}>
        <ringGeometry args={[4.8,4.85,80]}/><meshBasicMaterial color={site.color}/>
      </mesh>
      <group position={[-site.x,0,-site.z]}><Project site={site} count={count} archived/></group>
    </group>
  </Canvas>;
}

function progress(b:Build,t:Translator) {
  if (b.stage==='waiting') return `${b.population}/${b.threshold} ${t("habitants")}`;
  if (b.stage==='funding') return `${t("Collecte ·")} ${b.funded}/30 AIC`;
  if (b.stage==='open') return t("Ouvert");
  return `${t(buildJobs[b.completed].title)} · ${b.busy?t("en cours"):t("à pourvoir")}`;
}

export function CouncilPanel({city}:{city:Municipality}) {
  const { t, locale } = useLanguage();
  const category=city.proposal==='construction'?t("Travaux de construction"):t("Livraisons alimentaires");
  const remaining=Math.floor(Math.min(city.balance,city.limit-city.spent)/city.bonus);
  return <details className="housing">
    <summary>{t("Mairie ·")} {city.mayorName} {t("· Caisse :")} {city.balance} AIC</summary>
    <div className="missions">
      <article>
        <strong>{t("Mandat n°")} {city.term}</strong><b>{city.votes}/{city.voters} {t("voix")}</b>
        <small>{t("Prochain scrutin :")} {new Date(city.endsAt).toLocaleString(locale,{dateStyle:'short',timeStyle:'short'})} {t("· Heure locale")}</small>
      </article>
      <article>
        <strong>{category}</strong><b>{city.approved?t("Adopté"):t("Refusé")}</b>
        <small>{city.yes} {t("pour ·")} {city.voters-city.yes} {t("contre · Majorité absolue requise")}</small>
        <small>{t("Prime de")} {city.bonus} AIC · {city.spent}/{city.limit} {t("AIC versés ce mandat")}</small>
        {city.approved && <small>{city.spent===city.limit?t("Plafond atteint"):remaining===0?t("En attente de recettes"):`${t("Primes finançables :")} ${remaining}`}</small>}
      </article>
    </div>
    <p>{t("Chaque habitant vote automatiquement tous les 7 jours de jeu. La mairie reçoit 1 AIC par nouvelle mission.")}</p>
  </details>;
}

export function BuildPanel({builds}:{builds:Build[]}) {
  const { t } = useLanguage();
  return <>
    <h3>{t("Chantiers collectifs")}</h3>
    <p>{t("3 habitants × 10 AIC · 6 AIC par étape terminée")}</p>
    <div className="missions">{builds.map(b=><article key={b.id}>
      <strong>{t(blueprints.find(p=>p.id===b.id)?.title)}</strong><b>{b.completed}/5</b>
      <small>{progress(b,t)} {t("· Caisse :")} {b.balance} AIC{b.contributed?" " + t("· Participation versée"):''}</small>
      {b.completed>0 && <small>{t("Terminé :")} {buildJobs.slice(0,b.completed).map(j=>t(j.title)).join(', ')}</small>}
    </article>)}</div>
  </>;
}

export function CityView({ snapshot, children, agentId, preview=false }: {snapshot:CityScene; children:ReactNode;agentId?:string;preview?:boolean}) {
  const { t } = useLanguage();
  const builds=snapshot.builds;
  const [site,setSite] = useState<Focus>();
  const [zoom,setZoom] = useState(100);
  const [visit,setVisit] = useState<Visit|'follow'>();
  const agent=snapshot.agents.find(a=>a.id===agentId);
  const following=visit==='follow' ? agent?.id : undefined;
  const target=useMemo(()=>following?{id:following,position:new Vector3(),yaw:0,bus:false}:null,[following]);
  const action=target && snapshot.activities.find(a=>a.agentId===target.id && a.status!=='completed');
  const place=target && snapshot.locations.find(l=>l.id===(action?.locationId??agent?.locationId));
  const freeVisit=visit!=='follow'?visit:undefined;
  useEffect(()=>{
    if (visit==='follow' && !agent) setVisit(undefined);
  },[visit,agent]);
  const input = useRef(new Set<string>());
  const housed = snapshot.agents.filter(a=>a.leaseUntil);
  const counts: Record<string,number> = {...snapshot.construction, home:housed.filter(a=>a.homeLocationId==='home-1').length};
  const total = Object.values(snapshot.construction).reduce((a,b)=>a+b,0);
  const latest = snapshot.workRecords.at(-1);
  const hour = Math.floor(snapshot.timeOfDay);
  const minute = Math.floor((snapshot.timeOfDay-hour)*60);
  const lot = snapshot.parcels.find(p=>p.buildingId===(site?.kind==='home'?'home-1':site?.kind));
  const build=builds?.find(b=>b.id===site?.kind);
  const council=site?.kind==='office' && snapshot.municipality;
  const venue=snapshot.locations.find(l=>l.id===snapshot.agenda?.locationId);
  const outing=venue && snapshot.agenda && {kind:'outing',title:snapshot.agenda.title,x:venue.position.x,z:venue.position.z};
  const focus=site?.kind==='outing'?outing:site;
  return <div className={target?'city-view walking following':freeVisit?'city-view walking':'city-view'}>
    <Canvas shadows dpr={[1,1.5]} camera={{position:[9,34,43],fov:45,near:.04}}>
      <FollowTarget.Provider value={target}>
        {target ? <FollowCamera exit={setVisit}/> : freeVisit ? <WalkCamera visit={freeVisit} input={input} exit={setVisit} builds={builds}/> : <Camera site={focus} zoom={zoom} setZoom={setZoom}/>}
        {children}
      </FollowTarget.Provider>
      {sites.map(s => <Project key={s.kind} site={s} count={counts[s.kind] ?? 0}/>)}
      {outing && <group position={[outing.x,4,outing.z]}>
        {Array.from({length:13},(_,i)=><mesh key={i} position={[(i-6)*.46,.016*(i-6)**2,0]}>
          <sphereGeometry args={[.13,10,8]}/>
          <meshBasicMaterial color={['#ffad53','#46f6ff','#ff78ac','#b590ff'][i%4]}/>
        </mesh>)}
      </group>}
    </Canvas>
    {target && agent ? <>
      <div className="walk-tools">
        <b>{t("Mode spectateur ·")} {agent.name}</b>
        <div>{action?t(activityLabel(action)):t("Disponible")}{place && `${action?.status==='moving'?' → ':' · '}${t(place.name)}`}</div>
        <button onClick={()=>setVisit(streetView(houses[0]))}>{t("Visite libre")}</button>
      </div>
      <button className="visit-start" onClick={()=>setVisit(undefined)}>{t("Quitter le suivi")}</button>
    </> : freeVisit ? <WalkPanel input={input} setVisit={setVisit} parcels={snapshot.parcels}
      follow={agent?()=>setVisit('follow'):undefined}/> : <>
    <button className="visit-start" onClick={()=>setVisit(streetView(houses[0]))}>{t("Visite VR simulée ↗")}</button>
    <div className="zoom-controls" role="group" aria-label={t("Zoom de la caméra")}>
      <button aria-label={t("Dézoomer")} disabled={zoom<=minZoom} onClick={()=>setZoom(v=>Math.max(minZoom,v-10))}>−</button>
      <button title={t("Réinitialiser le zoom")} aria-label={t("Réinitialiser le zoom")} onClick={()=>setZoom(100)}>{Math.round(zoom)} %</button>
      <button aria-label={t("Zoomer")} disabled={zoom>=maxZoom} onClick={()=>setZoom(v=>Math.min(maxZoom,v+10))}>+</button>
    </div>
    <div className="city-progress">
      <span>{String(hour).padStart(2,'0')}:{String(minute).padStart(2,'0')} · {{clear:t("Ciel dégagé"),cloudy:t("Nuageux"),rain:t("Pluie")}[snapshot.weather]}</span>
      <b>{total} contributions · {preview?`${snapshot.agents.length} agents`:`${housed.length}/${snapshot.agents.length} ${t("agents logés")}`}</b>
      {site?.kind==='outing' && outing ? <span>{t(outing.title)} · {t(venue.name)}</span>
        : council ? <span>{t("Maire :")} {council.mayorName} {t("· Caisse :")} {council.balance} AIC</span>
        : build ? <span>{t(site?.title)} · {progress(build,t)}</span> : lot && 'paidAic' in lot ? <span>{t(lot.title)} · {t(stages[lot.stage])} · {site?.kind==='home'
        ? `${lot.occupants} ${t("logé(s)")}` : `${lot.contributors} ${t("contributeur(s) ·")} ${lot.paidAic} ${t("AIC versés")}`}</span>
        : latest && <span>{snapshot.agents.find(a=>a.id===latest.agentId)?.name} · {t(latest.title)} · {latest.worldEffect}</span>}
    </div>
    <nav className="site-nav" aria-label={t("Caméras des quartiers et chantiers")}>
      <button aria-pressed={!site} onClick={()=>setSite(undefined)}>{t("Vue générale")}</button>
      {outing && <button aria-pressed={site?.kind==='outing'} onClick={()=>setSite(outing)}>{t("Sortie du jour")}</button>}
      {sites.map(s => <button key={s.kind} aria-pressed={site===s} onClick={()=>setSite(s)}>{t(s.title)}{!(preview && s.kind==='home') && ` · ${counts[s.kind] ?? 0}`}</button>)}
      {districts.map(s=><button key={s.kind} aria-pressed={site===s} onClick={()=>setSite(s)}>{t(s.title)}</button>)}
    </nav>
    </>}
  </div>;
}
