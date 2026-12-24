import { ConflictException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { transfer } from './database';
import { recordEvent } from './journal';
import { foodJobs, foodOffers, type Activity, type FoodStock } from './types';

const harvested = {harvest:{status:'completed'},preparationId:null};
const packed = {preparation:{status:'completed'},deliveryId:null};
const shelf = (locationId:string)=>({delivery:{locationId,status:'completed'},purchaseId:null});

export async function foodStock(db:PrismaClient):Promise<FoodStock> {
  const [harvestedCount,packedCount,supermarket,cafe] = await db.$transaction([
    db.foodLot.count({where:harvested}),
    db.foodLot.count({where:packed}),
    db.foodLot.count({where:shelf('supermarket')}),
    db.foodLot.count({where:shelf('cafe')}),
  ], {isolationLevel:'RepeatableRead'});
  return {harvested:harvestedCount,packed:packedCount,supermarket,cafe};
}

// Attaching an activity reserves the input. Its output appears only after settlement.
export async function reserveFood(tx:Prisma.TransactionClient, activity:Activity) {
  const {id,type,locationId,agentId} = activity;
  if (type==='harvest') {
    await tx.foodLot.create({data:{harvestId:id}});
    return;
  }
  const offer = foodOffers.find(o=>o.type===type && o.locationId===locationId);
  if (type!=='pack' && type!=='deliver' && !offer) return;
  const available = type==='pack' ? harvested : type==='deliver' ? packed : shelf(locationId);
  const lot = await tx.foodLot.findFirst({
    where:available, orderBy:[{createdAt:'asc'},{harvestId:'asc'}],
    include:{harvest:true,preparation:true,delivery:true},
  });
  if (!lot) throw new ConflictException('Rupture de stock : aucun lot disponible');
  const claimed = await tx.foodLot.updateMany({
    where:{harvestId:lot.harvestId,...available},
    data:type==='pack'?{preparationId:id}:type==='deliver'?{deliveryId:id}:{purchaseId:id},
  });
  if (!claimed.count) throw new ConflictException('Lot déjà réservé, actualiser les stocks');
  if (!offer) return;
  const source = `food:${id}`;
  await transfer(tx,source,agentId,'food-sales',offer.price);
  await recordEvent(tx,agentId,{kind:type,source,objectId:lot.harvestId,locationId,aic:-offer.price});
  for (const task of [lot.harvest,lot.preparation,lot.delivery]) {
    const job = foodJobs.find(j=>j.type===task?.type && j.locationId===task.locationId);
    if (!task || !job) throw new ConflictException('Lot sans provenance complète');
    const payment = `${source}:${job.type}`;
    await transfer(tx,payment,'food-sales',task.agentId,job.wage);
    await recordEvent(tx,task.agentId,{
      kind:job.type,source:payment,objectId:lot.harvestId,locationId:job.locationId,aic:job.wage,
    });
  }
}
