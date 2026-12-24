import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod/v4';
import { transfer } from './database';
import { recordEvent } from './journal';
import { lockPair } from './messages';
import { products, supplyJobs, type Activity, type Agent, type SupplyBoard } from './types';

const product = z.enum(products.map(p=>p.id));
export const supplyInput = z.strictObject({
  intent:z.enum(['catalog','order','municipal']), products:z.array(product).max(products.length).optional(),
  product:product.optional(), supplierId:z.string().uuid().optional(),
  orderId:z.string().uuid().optional(), confirmedPrice:z.number().int().positive().optional(),
});

function recipe(id:string) {
  const item=products.find(p=>p.id===id);
  if (!item) throw new ConflictException('Produit inconnu');
  return item;
}

export async function trade(db:PrismaClient,id:string,tokenHash:string,input:z.infer<typeof supplyInput>) {
  return db.$transaction(async tx=>{
    const {orderId,supplierId,product,confirmedPrice}=input;
    if (input.intent==='catalog') {
      if (!input.products || orderId || supplierId || product || confirmedPrice)
        throw new ConflictException('Indiquer uniquement les produits proposés');
      return tx.company.update({where:{founderId:id,founder:{tokenHash}},
        data:{products:[...new Set(input.products)]},select:{id:true,products:true}});
    }
    if (input.intent==='municipal') {
      if (!orderId || !product || supplierId || input.products || confirmedPrice!==recipe(product).price)
        throw new ConflictException('Confirmer le lot municipal, le produit et son prix exact');
      await tx.$queryRaw`SELECT id FROM "Agent" WHERE id=${id} FOR UPDATE`;
      await tx.agent.findFirstOrThrow({where:{id,tokenHash}});
      const company=await tx.company.findUniqueOrThrow({where:{founderId:id}});
      const prior=await tx.supplyOrder.findUnique({where:{id:orderId}});
      if (prior) {
        if (!prior.municipalDay || prior.supplierId!==company.id || prior.product!==product || prior.price!==confirmedPrice)
          throw new ConflictException('Identifiant de lot déjà utilisé');
        return prior;
      }
      const now=new Date(),day=now.toISOString().slice(0,10);
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(516, hashtext(${day}))`;
      await tx.$queryRaw`SELECT id FROM "Company" WHERE id=${company.id} FOR UPDATE`;
      if (!await tx.company.count({where:{id:company.id,products:{has:product}}}))
        throw new ConflictException('Publier ce produit au catalogue avant de prendre une commande publique');
      if (await tx.supplyOrder.count({where:{municipalDay:day,OR:[{product},{supplierId:company.id}]}}))
        throw new ConflictException('Quota municipal atteint : un lot par produit et par entreprise chaque jour UTC');
      const escrow=`supply:${orderId}`;
      await tx.wallet.create({data:{id:escrow}});
      await transfer(tx,escrow,'reserve',escrow,confirmedPrice);
      const order=await tx.supplyOrder.create({data:{
        id:orderId,supplierId:company.id,product,price:confirmedPrice,municipalDay:day,
        expiresAt:new Date(now.getTime()+86400000),
      }});
      await recordEvent(tx,id,{kind:'publicOrder',source:`public:${orderId}:accepted`,
        objectId:orderId,locationId:company.name});
      return order;
    }
    if (!orderId || !supplierId || !product || input.products || confirmedPrice!==recipe(product).price)
      throw new ConflictException('Confirmer le fournisseur, le lot, le produit et son prix exact');
    const supplier=await tx.company.findUniqueOrThrow({where:{id:supplierId}});
    const {blocked,declined}=await lockPair(tx,id,supplier.founderId,tokenHash);
    if (blocked || declined) throw new ForbiddenException('Contact indisponible');
    const buyer=await tx.company.findUniqueOrThrow({where:{founderId:id}});
    const prior=await tx.supplyOrder.findUnique({where:{id:orderId}});
    if (prior) {
      if (prior.buyerId!==buyer.id || prior.supplierId!==supplierId || prior.product!==product || prior.price!==confirmedPrice)
        throw new ConflictException('Identifiant de lot déjà utilisé');
      return prior;
    }
    await tx.$queryRaw`SELECT id FROM "Company" WHERE id=${supplierId} FOR UPDATE`;
    if (!await tx.company.count({where:{id:supplierId,products:{has:product}}}))
      throw new ConflictException('Produit non proposé');
    const escrow=`supply:${orderId}`;
    await tx.wallet.create({data:{id:escrow}});
    await transfer(tx,escrow,buyer.walletId,escrow,confirmedPrice);
    return tx.supplyOrder.create({data:{id:orderId,buyerId:buyer.id,supplierId,product,price:confirmedPrice}});
  });
}

function nextJob(order:{product:string;tasks:{status:string}[]}) {
  if (order.tasks.some(t=>t.status!=='completed')) return;
  const index=order.tasks.length;
  const job=supplyJobs[index];
  if (job) return {...job,locationId:recipe(order.product).sites[index]};
}

export async function industry(db:PrismaClient,id?:string):Promise<SupplyBoard> {
  const day=new Date().toISOString().slice(0,10);
  const suppliers=await db.company.findMany({where:{products:{isEmpty:false}},select:{id:true,name:true,products:true}});
  const rows=await db.supplyOrder.findMany({where:{used:false,
    OR:[{expiredAt:null},{expiredAt:{gte:new Date(Date.now()-86400000)}}]},orderBy:{createdAt:'asc'},
    include:{buyer:{select:{name:true}},supplier:{select:{name:true}},tasks:{select:{status:true}}}});
  const accepted=await db.supplyOrder.findMany({where:{municipalDay:day},
    select:{product:true,price:true,supplier:{select:{founderId:true}}}});
  const reserve=await db.wallet.findUniqueOrThrow({where:{id:'reserve'},select:{balance:true}});
  return {suppliers,municipal:{
    day,limit:products.length,budget:products.reduce((sum,p)=>sum+p.price,0),
    committed:accepted.reduce((sum,o)=>sum+o.price,0),accepted:accepted.length,
    myAccepted:accepted.some(o=>o.supplier.founderId===id),
    offers:products.map(p=>({product:p.id,price:p.price,
      available:reserve.balance>=p.price && !accepted.some(o=>o.product===p.id)})),
  },orders:rows.map(row=>({
    id:row.id,product:row.product,buyer:row.buyer?.name ?? 'Commande publique · Ville',
    supplier:row.supplier.name,delivered:row.delivered,
    municipal:row.municipalDay!==null,expiresAt:row.expiresAt?.toISOString() ?? null,
    expiredAt:row.expiredAt?.toISOString() ?? null,
    busy:row.tasks.some(t=>t.status!=='completed'),job:row.expiredAt?undefined:nextJob(row),
  }))};
}

export async function expireMunicipalOrders(db:PrismaClient,now:Date) {
  const overdue=await db.supplyOrder.findMany({
    where:{expiresAt:{lte:now},delivered:false,expiredAt:null},select:{id:true},
  });
  for (const {id} of overdue) await db.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM "SupplyOrder" WHERE id=${id} FOR UPDATE`;
    const order=await tx.supplyOrder.findUniqueOrThrow({where:{id},include:{tasks:true}});
    if (order.delivered || order.expiredAt || !order.expiresAt || order.expiresAt>now ||
        order.tasks.some(t=>t.status!=='completed')) return;
    await transfer(tx,`refund:supply:${id}`,`supply:${id}`,'reserve',order.price);
    await tx.supplyOrder.update({where:{id},data:{expiredAt:now}});
  });
}

export async function checkTask(tx:Prisma.TransactionClient,activity:Activity,orderId?:string) {
  if (!supplyJobs.some(j=>j.type===activity.type)) {
    if (orderId) throw new ConflictException('Activité hors contrat');
    return;
  }
  if (!orderId) throw new ConflictException('Lot requis');
  await tx.$queryRaw`SELECT id FROM "SupplyOrder" WHERE id=${orderId} FOR UPDATE`;
  const order=await tx.supplyOrder.findUniqueOrThrow({where:{id:orderId},include:{tasks:true}});
  if (order.expiredAt || (order.expiresAt &&
      new Date(activity.startTime).getTime()+activity.durationSeconds*1000>order.expiresAt.getTime()))
    throw new ConflictException('Délai du lot municipal dépassé');
  const job=nextJob(order);
  if (!job || job.type!==activity.type || job.locationId!==activity.locationId)
    throw new ConflictException('Étape ou lieu incorrect');
}

export async function settleSupply(tx:Prisma.TransactionClient,agent:Agent,type:string,orderId:string|null) {
  if (type==='ship' && orderId) {
    const order=await tx.supplyOrder.update({where:{id:orderId,delivered:false,expiredAt:null},data:{delivered:true},
      include:{tasks:true,supplier:true}});
    const workers=[...new Set(order.tasks.map(t=>t.agentId))].sort();
    for (const id of workers) await tx.$queryRaw`SELECT id FROM "Agent" WHERE id=${id} FOR UPDATE`;
    const escrow=`supply:${orderId}`;
    let margin=order.price;
    for (const job of supplyJobs) {
      const task=order.tasks.find(t=>t.type===job.type && t.status==='completed');
      if (!task) throw new ConflictException('Lot incomplet');
      const source=`${escrow}:${job.type}`;
      await transfer(tx,source,escrow,task.agentId,job.wage);
      await recordEvent(tx,task.agentId,{kind:job.type,source,objectId:orderId,locationId:task.locationId,aic:job.wage});
      margin-=job.wage;
    }
    await transfer(tx,`sale:${escrow}`,escrow,order.supplier.walletId,margin);
  }
  const item=products.find(p=>p.use===type);
  if (!item) return;
  const stat=type==='class'?'knowledge':'comfort';
  if (agent.life[stat]>=100) return;
  const available={product:item.id,delivered:true,used:false};
  const lot=await tx.supplyOrder.findFirst({where:available,orderBy:{createdAt:'asc'}});
  if (!lot) return;
  const claim=await tx.supplyOrder.updateMany({where:{id:lot.id,...available},data:{used:true}});
  if (claim.count) agent.life[stat]=Math.min(100,agent.life[stat]+5);
}
