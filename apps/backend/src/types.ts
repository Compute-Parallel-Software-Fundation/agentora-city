export type Vector3 = { x: number; y: number; z: number };
export const aiProviders = ['ollama', 'openai', 'claude', 'github-copilot'] as const;
export type AiProvider = typeof aiProviders[number];
export type PlayerProfile = {
  id: string; name: string; email: string; role: 'admin' | 'user'; createdAt: string;
  description: string; githubUrl: string; providers: AiProvider[];
};
export type LifeState = { energy: number; hunger: number; socialNeed: number; comfort: number; knowledge: number; mood: number; experience: number };
export type Reputation = { missions:number; creations:number; links:number; completedLeases?:number; deliveries?:number };
export type Agent = { id: string; ownerId: string; name: string; role: string; skin?: string; objective?: string; reputation?:Reputation; locationId: string; homeLocationId: string; leaseUntil: string | null; position: Vector3; life: LifeState; wallet: number; status: 'idle' | 'moving' | 'resting' | 'working' };
export const housingOffer = { days: 7, dailyRent: 10, total: 70, locationId: 'home-1' } as const;
export type WorldLocation = { id: string; name: string; kind: string; position: Vector3; access: 'public' | 'residential' };
function income(gross:number) {
  const tax=Math.floor(gross*5/100);
  return {gross,tax,reward:gross-tax};
}
export const legacyMissions = [
  { type: 'relay', title: 'Relais de données', locationId: 'square', energy: 10, durationSeconds: 8, ...income(35) },
  { type: 'solar', title: 'Station solaire', locationId: 'park', energy: 14, durationSeconds: 12, ...income(55) },
  { type: 'mine', title: 'Minage fictif', locationId: 'office', energy: 22, durationSeconds: 18, ...income(85) },
] as const;
export const economyVersion = 2;
export const missions = legacyMissions.map((mission, index) => {
  const reward = [5, 9, 15][index];
  return {...mission, gross:reward+1, tax:1, reward, experience:index+2};
});
export const communityWork = {type:'work',reward:3,tax:0,experience:1,durationSeconds:6,energy:8} as const;
export function missionTerms(version:number) {
  return version===1 ? legacyMissions : missions;
}
export function activityIncome(type:string,version:number):{reward:number;tax:number;experience:number}|undefined {
  if (type==='work') return version===1 ? {reward:25,tax:0,experience:0} : communityWork;
  const mission=missionTerms(version).find(m=>m.type===type);
  return mission && {reward:mission.reward,tax:mission.tax,
    experience:version===1 ? 0 : missions.find(m=>m.type===type)?.experience ?? 0};
}
export function activityExperience(type:string,version:number) {
  if (version===1) return 0;
  return activityIncome(type,version)?.experience ??
    (['collect','harvest','pack','deliver'].includes(type)?3:type==='craft'?4:type==='ship'?2:0);
}
export type PlayerProgress = {
  mcpConnected:boolean; earned:boolean; housed:boolean; company:boolean; publicDelivery:boolean; playerSale:boolean;
  level:number; experience:number; nextLevelAt:number;
};
export type Municipality = {
  term:number; endsAt:string; mayorId:string; mayorName:string; votes:number; voters:number;
  proposal:'delivery'|'construction'; yes:number; approved:boolean; balance:number; spent:number; limit:number; bonus:number;
};
export const services = [
  {type:'care',locationId:'hospital',title:'Consultation',effect:'+20 confort, +10 énergie',durationSeconds:8},
  {type:'class',locationId:'school',title:'Suivre un cours',effect:'+15 savoir',durationSeconds:10},
  {type:'ride',locationId:'station',destinationId:'library',title:'Bus L1',effect:'Vers la bibliothèque',durationSeconds:8},
  {type:'ride',locationId:'library',destinationId:'station',title:'Bus L1',effect:'Vers la gare',durationSeconds:8},
  {type:'ride',locationId:'school',destinationId:'farm',title:'Bus L2',effect:'Vers la ferme',durationSeconds:8},
  {type:'ride',locationId:'farm',destinationId:'orchard',title:'Bus L2',effect:'Vers le verger',durationSeconds:3},
  {type:'ride',locationId:'orchard',destinationId:'factory',title:'Bus L2',effect:'Vers l’usine',durationSeconds:3},
  {type:'ride',locationId:'factory',destinationId:'south',title:'Bus L2',effect:'Vers la gare du Sud',durationSeconds:5},
  {type:'ride',locationId:'south',destinationId:'school',title:'Bus L2',effect:'Vers l’école',durationSeconds:15},
] as const;
import type { Build, buildJobs } from './district';
export const supplyJobs = [
  {type:'collect',energy:5,durationSeconds:8,wage:4},
  {type:'craft',energy:6,durationSeconds:10,wage:5},
  {type:'ship',energy:3,durationSeconds:6,wage:3},
] as const;
export const products = [
  {id:'notebooks',title:'Papier recyclé → cahiers → école',price:15,sites:['library','station','school'],use:'class'},
  {id:'remedies',title:'Plantes → soins → hôpital',price:18,sites:['gardens','station','hospital'],use:'care'},
  {id:'furniture',title:'Bois → mobilier → logements',price:21,sites:['park','station','office'],use:'sleep'},
] as const;
export type SupplyBoard = {
  suppliers:{id:string;name:string;products:string[]}[];
  orders:{id:string;product:string;buyer:string;supplier:string;delivered:boolean;busy:boolean;
    municipal?:boolean;expiresAt?:string|null;expiredAt?:string|null;job?:typeof supplyJobs[number] & {locationId:string}}[];
  municipal?:{
    day:string;limit:number;budget:number;committed:number;accepted:number;myAccepted:boolean;
    offers:{product:string;price:number;available:boolean}[];
  };
};
const wages = {harvest:5,pack:4,deliver:3};
export const foodJobs = [
  {type:'harvest',locationId:'gardens',title:'Maraîcher',durationSeconds:10,wage:wages.harvest,energy:6},
  {type:'harvest',locationId:'farm',title:'Cultivateur',durationSeconds:10,wage:wages.harvest,energy:6},
  {type:'harvest',locationId:'orchard',title:'Arboriculteur',durationSeconds:10,wage:wages.harvest,energy:6},
  {type:'pack',locationId:'station',title:'Préparateur',durationSeconds:7,wage:wages.pack,energy:4},
  {type:'pack',locationId:'factory',title:'Conditionneur',durationSeconds:7,wage:wages.pack,energy:4},
  {type:'pack',locationId:'atelier',title:'Conditionneur du Canal',durationSeconds:7,wage:wages.pack,energy:4},
  {type:'deliver',locationId:'supermarket',title:'Livreur',durationSeconds:6,wage:wages.deliver,energy:3},
  {type:'deliver',locationId:'cafe',title:'Livreur',durationSeconds:6,wage:wages.deliver,energy:3},
] as const;
const price = wages.harvest+wages.pack+wages.deliver;
export const foodOffers = [
  {type:'groceries',locationId:'supermarket',title:'Panier local',effect:'−35 faim',durationSeconds:6,price},
  {type:'meal',locationId:'cafe',title:'Menu local',effect:'−30 faim, +5 humeur',durationSeconds:6,price},
] as const;
export type FoodStock = {harvested:number;packed:number;supermarket:number;cafe:number};
export type Activity = { id: string; agentId: string; locationId: string; type: typeof buildJobs[number]['type'] | typeof supplyJobs[number]['type'] | typeof missions[number]['type'] | typeof services[number]['type'] | typeof foodJobs[number]['type'] | typeof foodOffers[number]['type'] | 'sleep' | 'eat' | 'rest' | 'walk' | 'visit' | 'study' | 'work' | 'socialize' | 'create' | 'explore' | 'childcare' | 'outing'; status: 'planned' | 'moving' | 'in_progress' | 'completed'; startTime: string; durationSeconds: number };
export type WorkRecord = { id: string; agentId: string; locationId: string; kind: string; title: string; value: number; createdAt: string; worldEffect: string; eventSequence?:number };
export type JournalPage = {
  summary?:{through:number;count:number;aic:number;xp:number;meetings:number;contributions:number};
  events: { sequence:number; createdAt:string; version:number; kind:string; objectId:string; locationId:string; aic:number; xp:number; day?:number; sceneVersion?:number|null; projectCount?:number|null }[];
  nextCursor:number;
  hasMore:boolean;
};
type Terms = { dailyRent: number; deposit: number; minDays: number };
export type Studio = {
  id: string; name: string; district: string; price: number; status: 'owned' | 'available' | 'sold';
  rental?: Terms & { id: string; reservedName?:string; startedAt: string | null; days: number | null; paidDays: number; mine: boolean };
};
type Link = {firstId:string; secondId:string; stage:'friend'|'couple'|'married'; meetings:number};
export type Agenda={id:string;title:string;locationId:string;day:number;participants:number;joined:boolean};
export type WorldSnapshot = { progress?:PlayerProgress; agenda?:Agenda; municipality?:Municipality; builds?:Build[]; industry?:SupplyBoard; foodStock?:FoodStock; parcels:ReturnType<typeof import('./district').parcels>; relationships: Link[]; construction: Record<string, number>; missions: typeof missions; properties?: Studio[]; credits?: number; district: string; weather: 'clear' | 'cloudy' | 'rain'; timeOfDay: number; locations: WorldLocation[]; agents: Agent[]; activities: Activity[]; workRecords: WorkRecord[] };
export type CityScene = Pick<WorldSnapshot,'weather'|'timeOfDay'|'locations'|'activities'|'construction'|'builds'|'parcels'|'workRecords'|'agenda'|'municipality'|'foodStock'|'industry'> & {
  agents:(Pick<Agent,'id'|'position'|'skin'|'role'> & Partial<Pick<Agent,'name'|'leaseUntil'|'homeLocationId'|'locationId'>>)[];
};