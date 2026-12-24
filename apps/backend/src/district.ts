// Metres, Y up, entrances facing +Z.
export const municipalHomes = ['home-1','tilleuls-1','tilleuls-2','cedres'] as const;
export const blueprints = [
  {id:'cedres',title:'Résidence des Cèdres',x:-6,z:22,wall:'#d8bc8d',threshold:10},
  {id:'atelier',title:'Atelier du Canal',x:6,z:22,wall:'#547873',threshold:13},
] as const;
export const buildJobs = [
  {type:'timber',title:'Bois de charpente',site:'park',energy:5,durationSeconds:8},
  {type:'blocks',title:'Blocs de construction',site:'factory',energy:5,durationSeconds:8},
  {type:'foundation',title:'Fondations',site:null,energy:6,durationSeconds:10},
  {type:'frame',title:'Ossature',site:null,energy:6,durationSeconds:10},
  {type:'finish',title:'Finitions',site:null,energy:4,durationSeconds:8},
] as const;
export type BuildId = typeof blueprints[number]['id'];
export type Build = {
  id:BuildId;threshold:number;population:number;funded:number;balance:number;contributed:boolean;
  stage:'waiting'|'funding'|'materials'|'foundation'|'structure'|'open';
  completed:number;busy:boolean;job?:typeof buildJobs[number] & {locationId:string};
};
export const houses = [
  {id:'elm-101',x:18,z:6,title:'ELM 101',wall:'#e7d2b4'},
  {id:'elm-102',x:25,z:6,title:'ELM 102',wall:'#b6cbc6'},
  {id:'elm-103',x:32,z:6,title:'ELM 103',wall:'#dfad8d'},
  {id:'cafe',x:-18,z:-8,title:'NORTHSTAR CAFÉ',wall:'#e3c89d'},
  {id:'library',x:21,z:-22,title:'BIBLIOTHÈQUE',wall:'#b46648',doorOffset:.35},
  {id:'office',x:29,z:-22,title:'BUREAU MUNICIPAL',wall:'#e3d7be',doorOffset:.35},
  {id:'station',x:-27,z:-22,title:'GARE ROUTIÈRE',wall:'#296783',doorOffset:.35},
  {id:'hospital',x:-19,z:-22,title:'HÔPITAL',wall:'#e5f0eb',doorOffset:.35},
  {id:'school',x:-27,z:6,title:'ÉCOLE',wall:'#c1764a'},
  {id:'supermarket',x:29,z:-9,title:'SUPERMARCHÉ',wall:'#5a8055'},
  {id:'farm',x:-28,z:32,title:'FERME DES PRÉS',wall:'#6f913a'},
  {id:'orchard',x:-20,z:32,title:'VERGER DU SUD',wall:'#8a9434'},
  {id:'factory',x:-12,z:32,title:'USINE DES HALLES',wall:'#48515b'},
  {id:'south',x:12,z:32,title:'GARE DU SUD',wall:'#296783'},
  {id:'tilleuls-1',x:-4,z:32,title:'Tilleuls 1',wall:'#d3ad78'},
  {id:'tilleuls-2',x:4,z:32,title:'Tilleuls 2',wall:'#d3ad78'},
  {id:'rives-1',x:20,z:32,title:'Studio Rives 1',wall:'#88aea8'},
  {id:'rives-2',x:28,z:32,title:'Studio Rives 2',wall:'#88aea8'},
  ...blueprints.map(({id,title,x,z,wall})=>({id,title,x,z,wall,doorOffset:1})),
].map(h=>({
  ...h,door:{x:h.x,z:h.z+3},approach:{x:h.x,y:0,z:h.z+3+(h.doorOffset??1)},
  public:!h.id.startsWith('elm-') && !h.id.startsWith('rives-') && !municipalHomes.some(home=>home===h.id),
}));

export const towers = [
  [-26,-6,8,15],[-19,22,8,18],[-6,-22,7,14],[6,-22,7,20],[19,-9,8,13],[29,22,8,18],
];

export const sitesV1 = [
  {kind:'relay',title:'Relais',x:0,z:-3,radius:1.2,color:'#46f6ff'},
  {kind:'solar',title:'Solaire',x:-6,z:8,radius:2.8,color:'#4faaff'},
  {kind:'mine',title:'Calcul',x:-6,z:-7,radius:2.8,color:'#c782ff'},
  {kind:'create',title:'Art public',x:6,z:-7,radius:2.7,color:'#ffad53'},
  {kind:'work',title:'Jardins',x:-18,z:7,radius:2.8,color:'#65f5a6'},
  {kind:'home',title:'Résidence',x:6,z:7,radius:2.8,color:'#ffe897'},
];

export function passable(x:number,z:number) {
  if (Math.abs(x)>34.6 || z< -25 || z>44) return false;
  if (Math.abs(z-37.8)<.32 && x> -25 && Math.abs(x-8*Math.round(x/8))<.32) return false;
  if (towers.some(([cx,cz,w])=>Math.abs(x-cx)<w/2+.25 && Math.abs(z-cz)<3.8)) return false;
  for (const h of houses) {
    const dx=Math.abs(x-h.x), dz=z-h.z;
    if (dx>3.28 || Math.abs(dz)>3.28) continue;
    if (dx>2.66 || dz< -2.66 || (dz>2.66 && Math.abs(x-h.door.x)>.55)) return false;
    if ((x-h.x< -1.4 && Math.abs(dz)<1.8) || (x-h.x>1.09 && Math.abs(dz-.5)<1.5) ||
        (h.id==='cafe' ? dx<2.48 && dz< -1.27 : dx<2.15 && dz< -1.45)) return false;
  }
  if (Math.abs(x)<1 && Math.abs(z)<1) return false;
  const curb = Math.abs(x-12);
  if (Math.abs(curb-3.29)<.72 && [-22,-9,7,22].some(at=>Math.abs(z-at)<.92)) return false;
  if (Math.abs(curb-3.29)<.48 && [-6,10].some(at=>Math.abs(z-at)<1.08)) return false;
  return !sitesV1.some(s=>Math.abs(x-s.x)<s.radius && Math.abs(z-s.z)<s.radius);
}

export type ContributionTotal = {agentId:string;type:string;count:number;paid:number};
type Resident = {homeLocationId:string;leaseUntil:Date|null;locationId:string};
type Property = {id:string;status:string;price:number};

export function parcels(totals:ContributionTotal[],residents:Resident[],properties:Property[],builds:Build[]=[]) {
  const now = Date.now();
  const tenants = (id:string)=>residents.filter(r=>r.homeLocationId===id && r.leaseUntil && r.leaseUntil.getTime()>now).length;
  const buildings = houses.map(({id,x,z,door,title,public:isPublic})=>{
    const property = properties.find(p=>p.id===id);
    return {
      parcelId:`genesis:${id}`,buildingId:id,x,z,door,title,stage:builds.find(b=>b.id===id)?.stage ?? 'open',
      ownership:isPublic?'public':municipalHomes.some(home=>home===id)?'municipal':property?.status,price:property?.price,
      occupants:isPublic?residents.filter(r=>r.locationId===id).length:tenants(id),
    };
  });
  const projects = sitesV1.map(({kind,x,z,title})=>{
    const rows = totals.filter(t=>t.type===kind);
    const count = rows.reduce((sum,t)=>sum+t.count,0);
    const home = kind==='home';
    return {
      parcelId:`genesis:${kind}`,buildingId:home?'home-1':kind,x,z,title,ownership:'public',
      occupants:home?tenants('home-1'):0,contributions:count,contributors:rows.length,
      paidAic:rows.reduce((sum,t)=>sum+t.paid,0),
      stage:home || count>=10?'open':count>=6?'facade':count>=3?'structure':count?'foundation':'planned',
    };
  });
  return [...buildings,...projects];
}
