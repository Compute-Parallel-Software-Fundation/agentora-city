import { ConflictException, ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { transfer } from './database';
import { recordEvent } from './journal';

const day = 86_400_000;
export const terms = { dailyRent: 100, deposit: 200, minDays: 7 };

@Injectable()
export class Rentals {
  private timer?: NodeJS.Timeout;
  constructor(@Inject(PrismaClient) private db: PrismaClient) {}

  async onModuleInit() {
    await this.settle();
    this.timer = setInterval(() => {
      this.settle().catch(error => Logger.error(error, 'Rentals'));
    }, 30_000);
  }

  onModuleDestroy() { clearInterval(this.timer); }

  async publish(propertyId: string, player: string) {
    const title = await this.db.propertyPurchase.findUnique({ where: { propertyId } });
    if (title?.buyerId !== player) throw new ForbiddenException('Propriétaire requis');
    return this.db.rental.create({ data: { id: randomUUID(), propertyId, ...terms } });
  }

  async withdraw(id: string, player: string) {
    const result = await this.db.rental.updateMany({
      where: { id, closedAt: null, tenantId: null, reservedId: null, purchase: { buyerId: player } },
      data: { closedAt: new Date() },
    });
    if (!result.count) throw new ConflictException('Annonce non modifiable');
    return { withdrawn: true };
  }

  async reserve(id: string, agentId: string, tokenHash: string, cancel: boolean) {
    return this.db.$transaction(async tx => {
      // Match the agent-then-rental lock order used by signing.
      await tx.$queryRaw`SELECT id FROM "Agent" WHERE id = ${agentId} FOR UPDATE`;
      const agent = await tx.agent.findFirstOrThrow({where:{id:agentId,tokenHash}});
      const claim = await tx.rental.updateMany({
        where: {id, closedAt:null, tenantId:null, reservedId:cancel ? agentId : null,
          purchase:{buyerId:{not:agent.ownerId}}, ...terms},
        data: {reservedId:cancel ? null : agentId},
      });
      if (!claim.count) throw new ConflictException('Réservation indisponible');
      const rental = await tx.rental.findUniqueOrThrow({where:{id},select:{propertyId:true}});
      await recordEvent(tx,agentId,{kind:cancel?'cancel':'reserve',source:`reservation:${randomUUID()}`,
        objectId:id,locationId:rental.propertyId});
      return {id, reservedId:cancel ? null : agentId, ...terms};
    });
  }

  async sign(id: string, tenantId: string, days: number, total: number, agent?: {id:string; tokenHash:string}) {
    return this.db.$transaction(async tx => {
      const offer = await tx.rental.findUnique({ where: { id }, include: { purchase: true } });
      if (!offer || offer.closedAt) throw new ConflictException('Annonce indisponible');
      if (offer.reservedId !== (agent?.id ?? null)) throw new ForbiddenException('Réservation incompatible');
      if (offer.purchase.buyerId === tenantId) throw new ForbiddenException('Location de son propre bien interdite');
      if (days < offer.minDays || total !== days * offer.dailyRent + offer.deposit)
        throw new ConflictException('Durée ou montant incorrect');
      if (offer.tenantId === tenantId && offer.days === days) return { id, total, startedAt: offer.startedAt };
      const startedAt = new Date();
      if (agent) {
        const updated = await tx.agent.updateMany({
          where:{...agent, ownerId:tenantId, status:'idle', OR:[{leaseUntil:null},{leaseUntil:{lte:startedAt}}]},
          data:{leaseUntil:new Date(startedAt.getTime()+days*day),homeLocationId:offer.propertyId},
        });
        if (!updated.count) throw new ConflictException('Bail non échu ou agent indisponible');
      }
      const escrowId = `escrow:${randomUUID()}`;
      await tx.wallet.create({ data: { id: escrowId } });
      const claim = await tx.rental.updateMany({
        where: { id, tenantId: null, closedAt: null, reservedId: offer.reservedId }, data: { startedAt, tenantId, days, escrowId },
      });
      if (!claim.count) throw new ConflictException('Studio déjà loué');
      await transfer(tx, `lock:${id}`, agent?.id ?? tenantId, escrowId, total);
      if (agent) await recordEvent(tx,agent.id,{kind:'escrow',source:`lock:${id}`,objectId:id,
        locationId:offer.propertyId,aic:-total});
      return { id, total, startedAt };
    });
  }

  async settle(now = new Date()) {
    const leases = await this.db.rental.findMany({
      where: { closedAt: null, startedAt: { lte: new Date(now.getTime() - day) } },
      include: { purchase: true },
    });
    for (const lease of leases) {
      const { id, days, tenantId, escrowId, startedAt, purchase, dailyRent, deposit } = lease;
      if (!days || !tenantId || !escrowId || !startedAt) throw new Error('Bail incomplet');
      const due = Math.min(days, Math.floor((now.getTime() - startedAt.getTime()) / day));
      for (let n = lease.paidDays + 1; n <= due; n++) {
        await this.db.$transaction(async tx => {
          const claim = await tx.rental.updateMany({
            where: { id, paidDays: n - 1, closedAt: null },
            data: { paidDays: n, closedAt: n === days ? new Date(startedAt.getTime() + days * day) : null },
          });
          if (!claim.count) return;
          const ownerId = purchase.buyerId;
          const payment = await transfer(tx, `rent:${id}:${n}`, escrowId, ownerId, dailyRent);
          const { rentSequence } = await tx.player.update({
            where:{id:ownerId}, data:{rentSequence:{increment:1}}, select:{rentSequence:true},
          });
          await tx.rentReceipt.create({data:{
            ownerId, sequence:rentSequence, rentalId:id, day:n, transactionId:payment.id,
          }});
          if (n === days) await transfer(tx, `refund:${id}`, escrowId, lease.reservedId ?? tenantId, deposit);
          if (n === days && lease.reservedId) await recordEvent(tx,lease.reservedId,{
            kind:'refund',source:`refund:${id}`,objectId:id,locationId:lease.propertyId,aic:deposit,
          });
        });
      }
    }
  }
}
