import { z } from 'zod';

const day=z.number().int().nonnegative();
export const society=z.object({
  timeOfDay:z.number().min(0).lt(24),
  children:z.array(z.object({
    homeId:z.string().uuid(),preferredId:z.string().uuid(),confirmedAt:z.string().datetime().nullable(),
    day,locationId:z.enum(['park','school','factory']).nullable(),status:z.enum(['due','in_progress','completed','inactive']),
  })).optional(),
  agenda:z.object({
    day,joined:z.boolean(),locationId:z.enum(['park','library','square','cafe']),
  }).optional(),
});
type City=z.infer<typeof society>;
type Plan={day:number;locationId:string} & ({type:'childcare';homeId:string}|{type:'outing'});

export function familyRound() {
  const reserved=new Set<string>();
  return (city:City,id:string):Plan|undefined=>{
    for (const child of city.children??[]) {
      if (!child.confirmedAt || !child.locationId || child.status!=='due' || reserved.has(child.homeId)) continue;
      if (child.preferredId!==id && city.timeOfDay<16) continue;
      reserved.add(child.homeId);
      return {type:'childcare',locationId:child.locationId,homeId:child.homeId,day:child.day};
    }
  };
}

export function outing({agenda,timeOfDay}:City,personality:string):Plan|undefined {
  if (!agenda || agenda.joined || timeOfDay<(personality==='sociable'?10:14) || timeOfDay>=22) return;
  return {type:'outing',day:agenda.day,locationId:agenda.locationId};
}

export function stillAvailable(city:City,plan:Plan) {
  if (plan.type==='outing') return city.agenda?.day===plan.day && !city.agenda.joined && city.agenda.locationId===plan.locationId;
  return city.children?.some(c=>c.homeId===plan.homeId && c.day===plan.day && c.locationId===plan.locationId && c.confirmedAt && c.status==='due');
}
