import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { Prisma, PrismaClient, SkillOrder } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod/v4';
import { transfer } from './database';
import { recordEvent } from './journal';
import { lockPair } from './messages';
import { economyVersion, missionTerms, missions } from './types';

const price = z.number().int().min(1).max(100);
export const offerInput = z.strictObject({
  kind:z.enum(['budget','sign']),price,version:z.number().int().nonnegative(),
  available:z.boolean(),example:z.boolean(),reservedFor:z.string().uuid().optional(),
});
export const orderInput = z.strictObject({
  intent:z.enum(['buy','deliver','refuse','rate']),orderId:z.string().uuid(),
  skillId:z.string().uuid().optional(),price:price.optional(),version:z.number().int().positive().optional(),
  target:z.union([z.literal(70),z.literal(900)]).optional(),title:z.string().trim().min(2).max(40).optional(),
  mission:z.enum(['relay','solar','mine']).optional(),runs:z.number().int().positive().max(100).optional(),
  color:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),motif:z.enum(['sun','moon','star']).optional(),
  stars:z.number().int().min(1).max(5).optional(),
});
const descriptions = {
  budget:{input:'Objectif logement : 70 ou 900 AIC',output:'Mission et nombre minimal de répétitions pour cette mission',
    sample:`70 AIC → ${Math.ceil(70/missions[2].reward)} minages fictifs à ${missions[2].reward} AIC nets`},
  sign:{input:'Nom de 2 à 40 caractères',output:'Couleur hexadécimale et motif : soleil, lune ou étoile',
    sample:'Studio Horizon → étoile · #ffc857'},
};

export async function market(db:PrismaClient,id:string) {
  const skills = await db.skill.findMany({orderBy:[{kind:'asc'},{id:'asc'}]});
  const stats = await db.skillOrder.groupBy({by:['skillId'],where:{state:'paid'},
    _count:{_all:true,stars:true},_avg:{stars:true}});
  const orders = await db.skillOrder.findMany({
    where:{OR:[{buyerId:id},{skill:{providerId:id}}]},orderBy:{dueAt:'desc'},
    select:{id:true,skillId:true,buyerId:true,version:true,price:true,state:true,dueAt:true,
      target:true,title:true,mission:true,runs:true,color:true,motif:true,stars:true,economyVersion:true},
  });
  return {orders:orders.map(o=>({...o,missions:o.target!==null?missionTerms(o.economyVersion):undefined})),
    skills:skills.map(({reservedFor,example,...s})=>{
    const {input,output,sample} = descriptions[z.enum(['budget','sign']).parse(s.kind)];
    const stat = stats.find(row=>row.skillId===s.id);
    return {...s,input,output,sample:example?sample:undefined,restricted:!!reservedFor,
      canBuy:s.available && s.providerId!==id && (!reservedFor || reservedFor===id),
      paid:stat?._count._all ?? 0,ratings:stat?._count.stars ?? 0,average:stat?._avg.stars ?? null};
  })};
}

export async function offerSkill(db:PrismaClient,id:string,tokenHash:string,input:z.infer<typeof offerInput>) {
  const {version,kind,price,available,example,reservedFor} = input;
  return db.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM "Agent" WHERE id=${id} FOR UPDATE`;
    await tx.agent.findFirstOrThrow({where:{id,tokenHash}});
    if (reservedFor) {
      if (reservedFor===id) throw new ConflictException('Acheteur distinct requis');
      await tx.agent.findUniqueOrThrow({where:{id:reservedFor}});
    }
    const key = {providerId:id,kind};
    const where = {providerId_kind:key};
    const current = await tx.skill.findUnique({where});
    if ((current?.version ?? 0)!==version) throw new ConflictException('Version périmée');
    const data = {price,available,example,reservedFor:reservedFor ?? null,version:version+1};
    return current ? tx.skill.update({where,data}) : tx.skill.create({data:{id:randomUUID(),...key,...data}});
  });
}

async function refund(tx:Prisma.TransactionClient,order:SkillOrder,state:'expired'|'refused') {
  const {id,escrowId,buyerId,price} = order;
  const source = `skill:${id}:refund`;
  await transfer(tx,source,escrowId,buyerId,price);
  await recordEvent(tx,buyerId,{kind:'skillRefund',objectId:id,source,locationId:'Marché',aic:price});
  return tx.skillOrder.update({where:{id},data:{state}});
}

export async function expireSkills(db:PrismaClient,now:Date) {
  const where = {state:'pending',dueAt:{lte:now}};
  const orders = await db.skillOrder.findMany({where});
  for (const order of orders) {
    await db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM "Agent" WHERE id=${order.buyerId} FOR UPDATE`;
      if (await tx.skillOrder.findFirst({where:{...where,id:order.id}})) await refund(tx,order,'expired');
    });
  }
}

export async function orderSkill(db:PrismaClient,id:string,tokenHash:string,input:z.infer<typeof orderInput>) {
  const {intent,orderId,skillId,version,price,target,title,mission,runs,color,motif,stars} = input;
  const where = {id:orderId};
  return db.$transaction(async tx=>{
    if (intent==='buy') {
      if (!skillId || !price || !version) throw new ConflictException('Offre, version et prix requis');
      const {providerId} = await tx.skill.findUniqueOrThrow({where:{id:skillId}});
      const {blocked,declined} = await lockPair(tx,id,providerId,tokenHash);
      if (blocked || declined) throw new ForbiddenException('Contact indisponible');
      const skill = await tx.skill.findFirstOrThrow({where:{id:skillId,version,price,available:true}});
      if (skill.reservedFor && skill.reservedFor!==id) throw new ForbiddenException('Offre réservée');
      if (skill.kind==='budget' ? (!target || title) : (!title || target)) throw new ConflictException('Entrée incompatible');
      const escrowId = `skill:${orderId}`;
      await tx.wallet.create({data:{id:escrowId}});
      const source = `skill:${orderId}:lock`;
      await transfer(tx,source,id,escrowId,price);
      await recordEvent(tx,id,{kind:'skillBuy',objectId:orderId,source,locationId:'Marché',aic:-price});
      if (skill.reservedFor) await tx.skill.update({where:{id:skillId},data:{available:false}});
      return tx.skillOrder.create({data:{id:orderId,skillId,version,price,buyerId:id,escrowId,
        target,title,economyVersion,dueAt:new Date(Date.now()+86400000)}});
    }
    const initial = await tx.skillOrder.findUniqueOrThrow({where,include:{skill:true}});
    const {buyerId,skill:{providerId}} = initial;
    const rating = intent==='rate';
    if (id!==(rating?buyerId:providerId)) throw new ForbiddenException('Rôle incompatible');
    await lockPair(tx,id,rating?providerId:buyerId,tokenHash);
    const order = await tx.skillOrder.findUniqueOrThrow({where});
    if (rating) {
      if (!stars || order.state!=='paid' || order.stars!==null) throw new ConflictException('Évaluation indisponible');
      return tx.skillOrder.update({where,data:{stars}});
    }
    if (order.state!=='pending') throw new ConflictException('Commande terminée');
    if (order.dueAt.getTime()<=Date.now()) return refund(tx,order,'expired');
    if (intent==='refuse') return refund(tx,order,'refused');
    if (order.target!==null) {
      const selected = missionTerms(order.economyVersion).find(m=>m.type===mission);
      if (!selected || runs!==Math.ceil(order.target/selected.reward) || color || motif)
        throw new ConflictException('Calcul de budget invalide');
    } else if (!color || !motif || mission || runs) throw new ConflictException('Proposition graphique invalide');
    const source = `skill:${orderId}:pay`;
    await transfer(tx,source,order.escrowId,id,order.price);
    await recordEvent(tx,id,{kind:'skillSale',source,objectId:orderId,locationId:'Marché',aic:order.price});
    await recordEvent(tx,buyerId,{kind:order.target?'budgetReady':'signReady',source:`skill:${orderId}:ready`,
      objectId:orderId,locationId:'Marché'});
    return tx.skillOrder.update({where,data:{state:'paid',mission,runs,color,motif}});
  });
}
