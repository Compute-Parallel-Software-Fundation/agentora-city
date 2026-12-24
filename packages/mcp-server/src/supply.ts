import { z } from 'zod';

const quantity = z.number().int().nonnegative();
const contractJob=z.object({
  type:z.enum(['collect','craft','ship']),locationId:z.string(),energy:quantity,
});
const buildJob=z.object({
  type:z.enum(['timber','blocks','foundation','frame','finish']),locationId:z.string(),energy:quantity,
});
const project=z.object({
  id:z.enum(['cedres','atelier']),population:quantity,threshold:quantity,contributed:z.boolean(),
  funded:z.number().int().min(0).max(30).multipleOf(10),busy:z.boolean(),
  stage:z.enum(['waiting','funding','materials','foundation','structure','open']),job:buildJob.optional(),
});
export const supply = z.object({
  builds:z.array(project).optional(),
  industry:z.object({orders:z.array(z.object({
    id:z.string().uuid(),busy:z.boolean(),delivered:z.boolean(),job:contractJob.optional(),
  }))}).optional(),
  foodStock:z.object({harvested:quantity,packed:quantity,supermarket:quantity,cafe:quantity}),
  foodJobs:z.array(z.object({
    type:z.enum(['harvest','pack','deliver']),locationId:z.string(),energy:quantity,
  })),
});
type Supply = z.infer<typeof supply>;
type Job = Supply['foodJobs'][number] | (z.infer<typeof contractJob> & {orderId:string})
  | (z.infer<typeof buildJob> & {buildId:string});

export function fundingRound() {
  const slots=new Map<string,number>();
  return ({builds}:Supply,agent:{leaseUntil:string|null;wallet:number;reservation:unknown},savingsGoal:number)=>{
    if (!agent.leaseUntil || agent.reservation || agent.wallet<70+savingsGoal+10) return;
    for (const b of builds??[]) {
      if (b.stage!=='funding' || b.population<b.threshold || b.contributed) continue;
      const remaining=Math.min(slots.get(b.id)??3,(30-b.funded)/10);
      if (!remaining) continue;
      slots.set(b.id,remaining-1);
      return {buildId:b.id,amount:10,savingsGoal};
    }
  };
}

export function shortages({foodStock:stock,foodJobs,industry,builds}:Supply,round=0) {
  const empty = (['supermarket','cafe'] as const).filter(id=>stock[id]===0);
  const tasks:Job[] = [];
  for (const [index,shop] of empty.entries()) {
    const type = index<stock.packed ? 'deliver' : index<stock.packed+stock.harvested ? 'pack' : 'harvest';
    const sites=foodJobs.filter(j=>j.type===type && (type!=='deliver' || j.locationId===shop));
    if (!sites.length) throw new Error(`Métier manquant : ${type} pour ${shop}`);
    tasks.push(sites[(round+index)%sites.length]);
  }
  for (const order of industry?.orders??[]) {
    if (order.job && !order.busy && !order.delivered) tasks.push({...order.job,orderId:order.id});
  }
  for (const b of builds??[]) {
    if (b.funded===30 && !b.busy && b.job) tasks.push({...b.job,buildId:b.id});
  }
  return tasks;
}

// One shared plan per cycle: the same lot must not recruit all ten agents.
export function supplyRound(round=0) {
  let tasks:Job[] | undefined;
  return (city:Supply,agent:{locationId:string;life:{energy:number;hunger:number}})=>{
    if (agent.life.energy<25 || agent.life.hunger>=70) return;
    tasks ??= shortages(city,round);
    const index = tasks.findIndex(job=>agent.life.energy>=job.energy+(agent.locationId===job.locationId?0:2));
    if (index!==-1) return tasks.splice(index,1)[0];
  };
}

export function stillNeeded(job:Job,{foodStock:stock,industry,builds}:Supply) {
  if ('buildId' in job) {
    const b=builds?.find(b=>b.id===job.buildId);
    return !!b && b.funded===30 && !b.busy && b.job?.type===job.type &&
      b.job.locationId===job.locationId && b.job.energy===job.energy;
  }
  if ('orderId' in job) {
    const order=industry?.orders.find(o=>o.id===job.orderId);
    return !!order && !order.busy && !order.delivered && order.job?.type===job.type &&
      order.job.locationId===job.locationId && order.job.energy===job.energy;
  }
  const missing = Number(stock.supermarket===0)+Number(stock.cafe===0);
  if (job.type==='harvest') return missing>stock.harvested+stock.packed;
  if (job.type==='pack') return missing>stock.packed && stock.harvested>0;
  return stock.packed>0 && (job.locationId==='cafe' ? stock.cafe===0 : stock.supermarket===0);
}
