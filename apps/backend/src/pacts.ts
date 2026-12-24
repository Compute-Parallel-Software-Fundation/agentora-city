import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { Agent, Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod/v4';
import { lockPair } from './messages';
import { housingOffer } from './types';
import { municipalHomes } from './district';

export const pactInput = z.strictObject({
  intent:z.enum(['family','ceremony','home','approve','accept','end','publish','hide','child','welcome','cancelChild']),
  partnerId:z.string().uuid(),
  pactId:z.string().uuid().optional(),
  rentalId:z.string().uuid().optional(),
});

async function compatibleHome(tx:Prisma.TransactionClient,host:Agent,guest:Agent,rentalId:string|null,
  now:Date,accepting:boolean) {
  if (!host.leaseUntil || host.leaseUntil<=now) throw new ConflictException('Bail actif requis');
  const occupants = [host.id,guest.id];
  if (await tx.pact.count({where:{kind:'home',confirmedAt:{not:null},until:{gt:now},
    OR:[{hostId:{in:occupants}},{guestId:{in:occupants}}]}}))
    throw new ConflictException('Foyer déjà constitué');
  if (!rentalId) {
    if (!municipalHomes.some(home=>home===host.homeLocationId) || guest.homeLocationId!==host.homeLocationId
      || !guest.leaseUntil || guest.leaseUntil<=now) throw new ConflictException('Deux baux municipaux actifs dans la même résidence requis');
    return host.leaseUntil<guest.leaseUntil ? host.leaseUntil : guest.leaseUntil;
  }
  const lease = await tx.rental.findFirstOrThrow({where:{id:rentalId,reservedId:host.id,tenantId:host.ownerId,
    propertyId:host.homeLocationId,closedAt:null,startedAt:{not:null},purchase:{buyerId:{not:guest.ownerId}}}});
  if (!lease.startedAt || !lease.days || lease.startedAt.getTime()+lease.days*86400000!==host.leaseUntil.getTime())
    throw new ConflictException('Échéance incompatible');
  if (accepting && (guest.status!=='idle' || (guest.leaseUntil && guest.leaseUntil>now) ||
    await tx.rental.count({where:{reservedId:guest.id,startedAt:null,closedAt:null}})))
    throw new ConflictException('Colocataire indisponible ou déjà logé');
  return host.leaseUntil;
}

export async function pact(db:PrismaClient,id:string,tokenHash:string,input:z.infer<typeof pactInput>) {
  const {intent,partnerId,pactId,rentalId} = input;
  return db.$transaction(async tx=>{
    const {actor,other,blocked,declined} = await lockPair(tx,id,partnerId,tokenHash);
    const now = new Date();
    if (intent==='approve') {
      if (!pactId || !rentalId || blocked || declined) throw new ForbiddenException('Accord ciblé requis');
      const approval = await tx.pact.updateMany({where:{
        id:pactId,kind:'home',guestId:partnerId,rentalId,confirmedAt:null,until:{gt:now},
        rental:{closedAt:null,purchase:{buyerId:actor.ownerId}},
      },data:{approved:true}});
      if (!approval.count) throw new ForbiddenException('Demande ou propriétaire incompatible');
      return {approved:true,pactId,rentalId,guestId:partnerId};
    }
    const pair = {OR:[{hostId:id,guestId:partnerId},{hostId:partnerId,guestId:id}]};
    const [firstId,secondId] = [id,partnerId].sort();
    if ((blocked || declined) && intent!=='end' && intent!=='hide' && intent!=='cancelChild') throw new ForbiddenException('Contact indisponible');
    if (intent==='family' || intent==='home' || intent==='ceremony') {
      if (pactId || (rentalId && intent!=='home')) throw new ConflictException('Proposition incompatible');
      if (intent==='ceremony') await tx.relationship.findFirstOrThrow({where:{firstId,secondId,stage:'married'}});
      if (await tx.pact.count({where:{...pair,kind:intent,AND:[{OR:[{until:null},{until:{gt:now}}]}]}}))
        throw new ConflictException('Accord déjà proposé');
      const until = intent==='home' ? await compatibleHome(tx,actor,other,rentalId ?? null,now,false) : null;
      return tx.pact.create({data:{id:randomUUID(),hostId:id,guestId:partnerId,kind:intent,rentalId,until}});
    }
    if (!pactId || rentalId) throw new ConflictException('Identifiant de proposition requis');
    const current = await tx.pact.findFirstOrThrow({where:{id:pactId,...pair}});
    const where = {id:pactId};
    if (intent==='child' || intent==='welcome' || intent==='cancelChild') {
      if (current.kind!=='home' || !current.confirmedAt || !current.until || current.until<=now)
        throw new ConflictException('Foyer confirmé et actif requis');
      const homeId=current.id;
      if (intent==='child') return tx.dependent.create({data:{homeId,proposerId:id,partnerId}});
      if (intent==='cancelChild') return tx.dependent.delete({where:{homeId,confirmedAt:null}});
      return tx.dependent.update({where:{homeId,partnerId:id,proposerId:partnerId,confirmedAt:null},data:{confirmedAt:now}});
    }
    if (intent==='end') {
      if (current.kind==='home' && current.rentalId && current.confirmedAt && current.until && current.until>now) {
        const guest = current.guestId===id ? actor : other;
        if (guest.status!=='idle') throw new ConflictException('Attendre la fin de l’activité');
        await tx.agent.update({where:{id:guest.id},data:{leaseUntil:null,homeLocationId:housingOffer.locationId}});
      }
      if (!current.confirmedAt && current.guestId===id) {
        const policy = {authorId:id,contactId:partnerId};
        await tx.contactPolicy.upsert({where:{authorId_contactId:policy},create:{...policy,declined:true},update:{declined:true}});
      }
      await tx.dependent.deleteMany({where:{homeId:pactId,confirmedAt:null}});
      await tx.pact.delete({where});
      return {ended:true};
    }
    if (intent==='publish' || intent==='hide') {
      if (current.kind!=='ceremony' || !current.confirmedAt) throw new ConflictException('Cérémonie confirmée requise');
      return tx.pact.update({where,data:current.hostId===id ? {hostPublic:intent==='publish'} : {guestPublic:intent==='publish'}});
    }
    if (current.guestId!==id || current.confirmedAt || (current.until && current.until<=now))
      throw new ConflictException('Invitation reçue active requise');
    if (current.kind==='home') {
      if (current.rentalId && !current.approved) throw new ForbiddenException('Accord du propriétaire requis');
      const until = await compatibleHome(tx,other,actor,current.rentalId,now,true);
      if (until.getTime()!==current.until?.getTime()) throw new ConflictException('Le bail a changé');
      if (current.rentalId) await tx.agent.update({where:{id},data:{homeLocationId:other.homeLocationId,leaseUntil:until}});
    }
    return tx.pact.update({where,data:{confirmedAt:now}});
  });
}
