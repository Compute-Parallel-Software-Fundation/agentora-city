import type { remember } from './memory.js';

type State = Awaited<ReturnType<typeof remember>>;
type Resident = {
  homeLocationId:string; locationId:string; leaseUntil:string|null;
  life:{energy:number;hunger:number;knowledge:number;socialNeed:number};
};
export type Choice = {
  type:'sleep'|'eat'|'rest'|'study'|'class'|'create'|'explore'|'socialize'|'ride'|'mission';
  locationId:string;
};

export function schedule(hour:number,agent:Resident,state:State):Choice[] {
  const {energy,hunger,knowledge,socialNeed}=agent.life;
  const here=agent.locationId;
  if (hunger>=70) return [{type:'eat',locationId:here}];
  if (hour<6 || hour>=22) {
    return agent.leaseUntil ? [{type:'sleep',locationId:agent.homeLocationId}] : [{type:'rest',locationId:here}];
  }
  if (energy<25) return [{type:'rest',locationId:here}];
  if (hunger>0 && (hour<8 || (hour>=12 && hour<14) || (hour>=19 && hour<21))) {
    return [{type:'eat',locationId:'cafe'}];
  }
  const {ambition,target,totals}=state.career;
  const goal=(totals[ambition]??0)<target ? ambition : undefined;
  const work:Choice={type:'mission',locationId:here};
  const art:Choice={type:'create',locationId:'square'};
  const leisure:Choice={type:'explore',locationId:'park'};
  const learning:Choice={type:hour<14?'class':'study',locationId:hour<14?'school':'library'};
  const social:Choice={type:'socialize',locationId:'cafe'};
  if (here==='station' && knowledge<100) return [{type:'ride',locationId:here},learning];
  if (here==='south' && knowledge<100 && hour<14) return [{type:'ride',locationId:here},learning];
  if (hour>=8 && hour<18) {
    const creative=goal==='create' || state.personality==='creative';
    return creative && state.memories.at(-1)?.fact.kind!=='create' ? [art,work] : [work,knowledge<100?learning:leisure];
  }
  if (socialNeed>=50 || goal==='meet') return [social,leisure];
  if (state.personality==='creative') return [art,leisure];
  return knowledge<100 ? [learning,leisure] : [leisure,social];
}
