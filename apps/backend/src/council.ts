import type { Activity, Agent, Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { transfer } from './database';
import { blueprints } from './district';
import { recordEvent } from './journal';
import type { Municipality } from './types';

const duration=7*3600000;
const limit=30;
const bonus=5;
export const treasury='municipality';
type Citizen=Pick<Agent,'id'|'name'|'role'|'experience'|'comfort'|'hunger'>;

// Each profession backs its most experienced representative. The spending vote is independent.
function election(citizens:Citizen[],construction:boolean) {
  const candidates=new Map<string,{person:Citizen;votes:number}>();
  const ahead=(a:Citizen,b:Citizen)=>a.experience>b.experience || (a.experience===b.experience && a.id<b.id);
  for (const person of citizens) {
    const candidate=candidates.get(person.role);
    if (!candidate) candidates.set(person.role,{person,votes:1});
    else {
      candidate.votes++;
      if (ahead(person,candidate.person)) candidate.person=person;
    }
  }
  const {person,votes}=[...candidates.values()].reduce((a,b)=>
    b.votes>a.votes || (b.votes===a.votes && ahead(b.person,a.person)) ? b : a);
  const priority=(c:Citizen)=>construction && c.hunger<50 && c.comfort<=70 ? 'construction' : 'delivery';
  const proposal=priority(person);
  const yes=citizens.filter(c=>priority(c)===proposal).length;
  return {mayorId:person.id,mayorName:person.name,votes,voters:citizens.length,proposal,yes};
}

export async function mandate(tx:Prisma.TransactionClient,now:Date) {
  const latest=()=>tx.council.findFirst({orderBy:{term:'desc'}});
  let last=await latest();
  if (last && last.endsAt>now) return last;
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(514, 1)`;
  last=await latest();
  if (last && last.endsAt>now) return last;
  const citizens=await tx.agent.findMany({select:{id:true,name:true,role:true,experience:true,comfort:true,hunger:true}});
  if (!citizens.length) return;
  const completed=await tx.activity.findMany({where:{buildId:{not:null},status:'completed',type:'finish'},select:{buildId:true}});
  const construction=blueprints.some(b=>citizens.length>=b.threshold && !completed.some(a=>a.buildId===b.id));
  const start=last?.endsAt.getTime()??now.getTime();
  const skipped=Math.floor((now.getTime()-start)/duration);
  return tx.council.create({data:{
    term:(last?.term??0)+skipped+1,electedAt:now,endsAt:new Date(start+(skipped+1)*duration),
    ...election(citizens,construction),
  }});
}

export function municipality(db:PrismaClient):Promise<Municipality|undefined> {
  return db.$transaction(async tx=>{
    const council=await mandate(tx,new Date());
    if (!council) return;
    const {balance}=await tx.wallet.findUniqueOrThrow({where:{id:treasury}});
    return {...council,proposal:z.enum(['construction','delivery']).parse(council.proposal),
      endsAt:council.endsAt.toISOString(),approved:council.yes*2>council.voters,balance,limit,bonus};
  });
}

export async function municipalBonus(tx:Prisma.TransactionClient,a:Activity) {
  const category=a.buildId?'construction':a.type==='deliver'?'delivery':undefined;
  if (!category) return;
  const council=await mandate(tx,new Date());
  if (!council || a.startTime<council.electedAt || category!==council.proposal || council.yes*2<=council.voters) return;
  await tx.$queryRaw`SELECT id FROM "Wallet" WHERE id=${treasury} FOR UPDATE`;
  const {balance}=await tx.wallet.findUniqueOrThrow({where:{id:treasury}});
  if (balance<bonus) return;
  const claim=await tx.council.updateMany({
    where:{term:council.term,spent:{lte:limit-bonus},endsAt:{gt:new Date()}},data:{spent:{increment:bonus}},
  });
  if (!claim.count) return;
  const source=`bonus:${a.id}`;
  await transfer(tx,source,treasury,a.agentId,bonus);
  await recordEvent(tx,a.agentId,{kind:'bonus',source,objectId:a.id,locationId:a.locationId,aic:bonus});
}
