import { passable } from '../../backend/src/district';
import { services, type Activity } from '../../backend/src/types';

type Point = {x:number;z:number};
export type Pose = 'Idle'|'Walk'|'Work'|'Eat'|'Sleep'|'Read'|'Talk';
const actions:Record<Activity['type'],string>={
  childcare:'Temps en famille',outing:'Sortie collective',
  walk:'Marche',ride:'Bus',sleep:'Sommeil',rest:'Repos',care:'Consultation',
  eat:'Repas',meal:'Menu local',groceries:'Panier local',class:'Cours',study:'Étude',
  work:'Travail',create:'Création',explore:'Promenade',visit:'Visite',socialize:'Vie sociale',
  harvest:'Récolte',pack:'Préparation',deliver:'Livraison',solar:'Énergie solaire',
  relay:'Relais',mine:'Calcul',
  collect:'Collecte',craft:'Fabrication',ship:'Livraison sur contrat',
  timber:'Bois de charpente',blocks:'Blocs',foundation:'Fondations',frame:'Ossature',finish:'Finitions',
};

export function activityLabel(activity:Activity) {
  if (activity.type==='ride') return services.find(s=>s.type==='ride' && s.destinationId===activity.locationId)?.title ?? actions.ride;
  return actions[activity.type];
}

// A ride stores the arrival stop. Each stop has exactly one incoming service.
export const busRoutes:Record<string,Point[]>={
  library:[{x:-27,z:-14.8},{x:21,z:-14.8}],
  station:[{x:21,z:-17.2},{x:-27,z:-17.2}],
  farm:[{x:-27,z:12.5},{x:-34,z:12.5},{x:-34,z:39.6},{x:-28,z:39.6}],
  orchard:[{x:-28,z:39.6},{x:-20,z:39.6}],
  factory:[{x:-20,z:39.6},{x:-12,z:39.6}],
  south:[{x:-12,z:39.6},{x:12,z:39.6}],
  school:[{x:12,z:39.6},{x:16,z:39.6},{x:17,z:41},{x:16,z:42.4},{x:-36,z:42.4},
    {x:-36,z:10.6},{x:-27,z:10.6}],
};

export function poseFor(type?:Activity['type']):Pose {
  switch(type) {
    case 'walk': return 'Walk';
    case 'sleep': return 'Sleep';
    case 'eat': case 'meal': case 'groceries': return 'Eat';
    case 'collect': case 'craft': case 'ship':
    case 'timber': case 'blocks': case 'foundation': case 'frame': case 'finish':
    case 'work': case 'create': case 'mine': case 'relay': case 'solar':
    case 'harvest': case 'pack': case 'deliver': return 'Work';
    case 'study': case 'class': return 'Read';
    case 'visit': case 'socialize': case 'childcare': case 'outing': return 'Talk';
    default: return 'Idle';
  }
}

export function pavement({x,z}:Point):Point {
  // The simulation uses the centre of the fountain and the park tree as destinations.
  if (x===0 && z===0) return {x,z:1.6};
  if (x===-11 && z===7) return {x,z:8.5};
  return {x,z};
}

const distance = (a:Point,b:Point)=>Math.hypot(b.x-a.x,b.z-a.z);
const clear = (x:number,z:number)=>passable(x,z) &&
  passable(x-.12,z-.12) && passable(x+.12,z-.12) && passable(x-.12,z+.12) && passable(x+.12,z+.12) &&
  !(Math.abs(z-7)<.45 && [-12.8,-11,-9.2].some(tree=>Math.abs(x-tree)<.45));

// Fill the nearest walkable rings rather than spreading large groups across the city.
const spots=new Map<string,Point[]>();
export function gathering(position:Point,index:number) {
  const {x,z}=pavement(position);
  const key=`${x}:${z}`;
  let points=spots.get(key);
  if (!points) {
    points=[{x,z}];
    for (let ring=1;points.length<100 && ring<=20;ring++) {
      for (let i=0;i<6*ring;i++) {
        const angle=i*Math.PI/(3*ring);
        const px=x+.85*ring*Math.cos(angle),pz=z+.85*ring*Math.sin(angle);
        if (clear(px,pz)) points.push({x:px,z:pz});
      }
    }
    spots.set(key,points);
  }
  return points[index%points.length];
}

function visible(a:Point,b:Point) {
  const n=Math.max(1,Math.ceil(distance(a,b)*5));
  for(let i=0;i<=n;i++) {
    if(!clear(a.x+(b.x-a.x)*i/n,a.z+(b.z-a.z)*i/n)) return false;
  }
  return true;
}

// A metre grid is sufficient for the streets. Simplify the resulting path only
// where the full segment remains clear, including the fractional door approaches.
type Node = Point & {previous?:Node};
const grid=new Map<number,boolean>();
const key=(x:number,z:number)=>(z+25)*71+x+35;

export function walkingRoute(start:Point,end:Point) {
  const from=pavement(start), to=pavement(end);
  if (visible(from,to)) return [from,to];
  const queue:Node[]=[from];
  const seen=new Set<number>();
  for(let i=0;i<queue.length;i++) {
    const point=queue[i];
    if (distance(point,to)<1.5 && visible(point,to)) {
      const route=[to];
      let next=point;
      while(next.previous) {
        if (!visible(next.previous,route[0])) route.unshift(next);
        next=next.previous;
      }
      return [from,...route];
    }
    for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1],[0,0]]) {
      const x=Math.round(point.x)+dx,z=Math.round(point.z)+dz;
      const id=key(x,z);
      if(seen.has(id)) continue;
      if(!grid.has(id)) grid.set(id,clear(x,z));
      if(!grid.get(id) || (i===0 && !visible(point,{x,z}))) continue;
      seen.add(id);
      queue.push({x,z,previous:point});
    }
  }
  throw new Error(`Trajet piéton introuvable : ${from.x},${from.z} → ${to.x},${to.z}`);
}

export function walkAt(route:Point[],progress:number) {
  let remaining=route.reduce((sum,p,i)=>i?sum+distance(route[i-1],p):0,0)*Math.max(0,Math.min(1,progress));
  for(let i=1;i<route.length;i++) {
    const a=route[i-1], b=route[i], length=distance(a,b);
    if(remaining<=length || i===route.length-1) {
      const t=length ? remaining/length : 1;
      return {x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,yaw:Math.atan2(b.x-a.x,b.z-a.z)};
    }
    remaining-=length;
  }
  throw new Error('Trajet piéton incomplet');
}
