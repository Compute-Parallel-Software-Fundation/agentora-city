import { ConflictException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod/v4';
import { transfer } from './database';
import { blueprints, buildJobs, type Build, type BuildId } from './district';
import { recordEvent } from './journal';
import { housingOffer, type Activity } from './types';

export const buildIdSchema=z.enum(blueprints.map(b=>b.id));
export const fundingInput=z.strictObject({
  buildId:buildIdSchema,amount:z.literal(10),savingsGoal:z.number().int().nonnegative(),
});
const budget=30;
const wage=budget/buildJobs.length;
const wallet=(id:string)=>`build:${id}`;
const pledge=(id:string,agentId:string)=>`${wallet(id)}:pledge:${agentId}`;

// The ledger and settled activities are the durable record, independent of the recent activity feed.
export async function buildBoard(tx:Prisma.TransactionClient,population:number,agentId?:string):Promise<Build[]> {
  const accounts=await tx.wallet.findMany({where:{id:{in:blueprints.map(b=>wallet(b.id))}},
    include:{entries:{where:{amount:{gt:0}}}}});
  const tasks=await tx.activity.findMany({where:{buildId:{not:null}},select:{buildId:true,status:true}});
  return blueprints.map(({id,threshold}):Build=>{
    const account=accounts.find(a=>a.id===wallet(id));
    if (!account) throw new ConflictException('Caisse de chantier absente');
    const funded=account.entries.reduce((sum,e)=>sum+e.amount,0);
    const steps=tasks.filter(t=>t.buildId===id);
    const completed=steps.filter(t=>t.status==='completed').length;
    const busy=completed!==steps.length;
    const stage=completed===buildJobs.length?'open':completed===4?'structure':completed===3?'foundation':
      funded===budget?'materials':population>=threshold?'funding':'waiting';
    const next=funded===budget && !busy ? buildJobs[completed] : undefined;
    return {id,threshold,population,stage,completed,busy,funded,balance:account.balance,
      contributed:!!agentId && account.entries.some(e=>e.transactionId===pledge(id,agentId)),
      job:next && {...next,locationId:next.site??`site-${id}`}};
  });
}

export function readBuilds(db:PrismaClient,population:number,agentId?:string) {
  return db.$transaction(tx=>buildBoard(tx,population,agentId),{isolationLevel:'RepeatableRead'});
}

export async function fund(db:PrismaClient,id:string,tokenHash:string,input:z.infer<typeof fundingInput>) {
  const {buildId,amount,savingsGoal}=input;
  return db.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM "Agent" WHERE id=${id} FOR UPDATE`;
    const agent=await tx.agent.findFirstOrThrow({where:{id,tokenHash,status:'idle',leaseUntil:{gt:new Date()}}});
    const account=wallet(buildId);
    await tx.$queryRaw`SELECT id FROM "Wallet" WHERE id=${account} FOR UPDATE`;
    const project=(await buildBoard(tx,await tx.agent.count(),id)).find(b=>b.id===buildId);
    if (!project || project.stage!=='funding' || project.contributed) throw new ConflictException('Collecte fermée ou participation déjà versée');
    if (await tx.rental.count({where:{reservedId:id,closedAt:null,startedAt:null}}))
      throw new ConflictException('Réservation privée prioritaire');
    await tx.$queryRaw`SELECT id FROM "Wallet" WHERE id=${id} FOR UPDATE`;
    const personal=await tx.wallet.findUniqueOrThrow({where:{id}});
    if (personal.balance-amount<housingOffer.total+savingsGoal) throw new ConflictException('Loyer et épargne protégés');
    const source=pledge(buildId,id);
    await transfer(tx,source,id,account,amount);
    await recordEvent(tx,agent.id,{kind:'pledge',source,objectId:buildId,locationId:`site-${buildId}`,aic:-amount});
    return {buildId,amount,funded:project.funded+amount};
  });
}

export async function requireOpen(tx:Prisma.TransactionClient,locationId:string) {
  if (blueprints.some(b=>b.id===locationId) && !await tx.activity.count({where:{buildId:locationId,type:'finish',status:'completed'}}))
    throw new ConflictException('Bâtiment encore en chantier');
}

export async function checkBuild(tx:Prisma.TransactionClient,activity:Activity,buildId?:BuildId) {
  if (!buildJobs.some(j=>j.type===activity.type)) {
    if (buildId) throw new ConflictException('Activité hors chantier');
    return;
  }
  if (!buildId) throw new ConflictException('Chantier requis');
  const job=(await buildBoard(tx,await tx.agent.count())).find(b=>b.id===buildId)?.job;
  if (!job || job.type!==activity.type || job.locationId!==activity.locationId)
    throw new ConflictException('Chantier non financé, étape indisponible ou lieu incorrect');
}

export async function payBuild(tx:Prisma.TransactionClient,task:{buildId:string|null;type:string;agentId:string;locationId:string}) {
  if (!task.buildId) return;
  const account=wallet(task.buildId);
  const source=`${account}:${task.type}`;
  await transfer(tx,source,account,task.agentId,wage);
  await recordEvent(tx,task.agentId,{kind:task.type,source,objectId:task.buildId,locationId:task.locationId,aic:wage});
}
