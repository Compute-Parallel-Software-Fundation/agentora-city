import type { Prisma, PrismaClient } from '@prisma/client';
import type { JournalPage } from './types';
import { missions } from './types';

type Fact = Pick<Prisma.AgentEventUncheckedCreateInput, 'kind'|'source'|'objectId'|'locationId'|'aic'|'xp'|'sceneVersion'|'projectCount'>;

export async function recordEvent(tx: Prisma.TransactionClient, agentId: string, fact: Fact) {
  // Serialize numbering per agent so a cursor cannot skip a later commit.
  const { eventSequence } = await tx.agent.update({
    where: { id:agentId }, data: { eventSequence: { increment:1 } }, select: { eventSequence:true },
  });
  await tx.agentEvent.create({ data: { ...fact, agentId, sequence:eventSequence } });
}

export async function journalPage(db: PrismaClient, agentId: string, after: number, limit = 10, through?:number): Promise<JournalPage> {
  const where = {agentId,sequence:{gt:after,lte:through}};
  const rows = await db.agentEvent.findMany({
    where, orderBy: { sequence:'asc' }, take:limit+1,
    select: { sequence:true, createdAt:true, version:true, kind:true, objectId:true, locationId:true, aic:true, xp:true,
      sceneVersion:true,projectCount:true },
  });
  const events = rows.slice(0,limit).map(row => ({ ...row, createdAt:row.createdAt.toISOString() }));
  const page:JournalPage = { events, nextCursor:events.at(-1)?.sequence ?? after, hasMore:rows.length>limit };
  if (through!==undefined) {
    const groups = await db.agentEvent.groupBy({by:['kind'],where,_sum:{aic:true,xp:true},_count:{_all:true}});
    const kinds = ['create','work',...missions.map(m=>m.type)];
    const summary = {through,count:0,aic:0,xp:0,meetings:0,contributions:0};
    for (const {kind,_sum,_count} of groups) {
      summary.count+=_count._all;
      summary.aic+=_sum.aic ?? 0;
      summary.xp+=_sum.xp ?? 0;
      if (kind==='meet') summary.meetings+=_count._all;
      if (kinds.includes(kind)) summary.contributions+=_count._all;
    }
    page.summary = summary;
  }
  return page;
}

export async function rentPage(db:PrismaClient, ownerId:string, after:number, through?:number):Promise<JournalPage> {
  const where = {ownerId,sequence:{gt:after,lte:through}};
  const rows = await db.rentReceipt.findMany({
    where, orderBy:{sequence:'asc'}, take:11,
    select:{
      sequence:true, day:true, transactionId:true, rental:{select:{propertyId:true}},
      transaction:{select:{createdAt:true,entries:{where:{walletId:ownerId},select:{amount:true}}}},
    },
  });
  const events = rows.slice(0,10).map(row => ({
    sequence:row.sequence, day:row.day, createdAt:row.transaction.createdAt.toISOString(),
    version:1, kind:'rent', objectId:row.transactionId, locationId:row.rental.propertyId,
    aic:row.transaction.entries[0].amount, xp:0,
  }));
  const page:JournalPage = { events, nextCursor:events.at(-1)?.sequence ?? after, hasMore:rows.length>10 };
  if (through!==undefined) {
    const credits = await db.ledgerEntry.aggregate({
      where:{walletId:ownerId,transaction:{rentReceipt:where}},_sum:{amount:true},_count:true,
    });
    page.summary = {through,count:credits._count,aic:credits._sum.amount ?? 0,xp:0,meetings:0,contributions:0};
  }
  return page;
}
