import type { PrismaClient } from '@prisma/client';
import { buildJobs } from './district';
import { missions } from './types';

export type Period = 'day' | 'month' | 'year';
const categories = ['entrepreneur','economist','social','builder','strategist','citizen'] as const;
export type Category = typeof categories[number];
type Result = {name:string; score:number; company?:string};
export type Challenge = {
  period:Period;
  since:string;
  asOf:string;
  podium:Result[];
  awards:{category:Category; winner:Result|null}[];
};

const contributions = new Set<string>(['create','work',...missions.map(m=>m.type),...buildJobs.map(j=>j.type)]);
const civic = new Set(['pledge','outing','deliver']);

export async function challenge(db:PrismaClient,period:Period,now=new Date()):Promise<Challenge> {
  const start = new Date(Date.UTC(now.getUTCFullYear(),period==='year'?0:now.getUTCMonth(),
    period==='day'?now.getUTCDate():1));
  const createdAt = {gte:start,lte:now};
  const {agents,events,partners,sales} = await db.$transaction(async tx=>{
    const agents = await tx.agent.findMany({where:{owner:{suspendedAt:null}},select:{id:true,name:true,
      studio:{select:{name:true,walletId:true}}}});
    const events = await tx.agentEvent.groupBy({by:['agentId','kind'],where:{createdAt},_count:true,_sum:{aic:true}});
    const partners = await tx.agentEvent.groupBy({by:['agentId','objectId'],where:{createdAt,kind:{in:['friend','couple','married']}}});
    const sales = await tx.ledgerEntry.groupBy({by:['walletId'],where:{transaction:{createdAt},amount:{gt:0},
      transactionId:{startsWith:'sale:supply:'}},_sum:{amount:true}});
    return {agents,events,partners,sales};
  },{isolationLevel:'RepeatableRead'});

  const margins = new Map(sales.map(s=>[s.walletId,s._sum.amount ?? 0]));
  const scores = agents.map(({id,name,studio:company})=>({
    id,name,company:company?.name,points:0,wins:0,
    entrepreneur:company ? margins.get(company.walletId) ?? 0 : 0,
    economist:0,social:0,builder:0,strategist:0,citizen:0,runs:0,income:0,energy:0,
  }));
  const byId = new Map(scores.map(s=>[s.id,s]));
  for (const {agentId,kind,_count,_sum} of events) {
    const s = byId.get(agentId);
    if (!s) continue;
    s.economist += _sum.aic ?? 0;
    if (contributions.has(kind)) s.builder += _count;
    if (civic.has(kind)) s.citizen += _count;
    const mission = missions.find(m=>m.type===kind);
    if (mission) {
      s.runs += _count;
      s.income += _sum.aic ?? 0;
      s.energy += mission.energy * _count;
    }
  }
  for (const {agentId} of partners) {
    const s = byId.get(agentId);
    if (s) s.social++;
  }
  for (const s of scores) {
    if (s.runs>=3) s.strategist = s.income / s.energy;
  }

  type Score = typeof scores[number];
  const alphabetical = (a:Score,b:Score)=>a.name.localeCompare(b.name,'fr') || a.id.localeCompare(b.id);
  const awards = categories.map(category=>{
    const top = scores.filter(s=>s[category]>0)
      .sort((a,b)=>b[category]-a[category] || alphabetical(a,b)).slice(0,3);
    top.forEach((s,i)=>{ s.points += 3-i; });
    const first = top[0];
    if (!first) return {category,winner:null};
    first.wins++;
    const winner:Result = {name:first.name,score:first[category]};
    if (category==='entrepreneur') winner.company = first.company;
    return {category,winner};
  });
  const podium = scores.filter(s=>s.points>0)
    .sort((a,b)=>b.points-a.points || b.wins-a.wins || alphabetical(a,b))
    .slice(0,3).map(s=>({name:s.name,score:s.points}));
  return {period,since:start.toISOString(),asOf:now.toISOString(),podium,awards};
}
