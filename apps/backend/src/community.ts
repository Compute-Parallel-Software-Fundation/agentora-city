import { ConflictException } from '@nestjs/common';
import { lockPair } from './messages';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod/v4';
import { randomUUID } from 'node:crypto';
import { recordEvent } from './journal';

export const socialInput = z.strictObject({
  partnerId: z.string().uuid(),
  intent: z.enum(['meet','friend','couple','married','decline','leave']),
});

export async function interact(db: PrismaClient, id:string, tokenHash:string, input:z.infer<typeof socialInput>) {
  const {partnerId, intent} = input;
  if (partnerId === id) throw new ConflictException('Deux agents distincts requis');
  const [firstId,secondId] = [id,partnerId].sort();
  const where = {firstId_secondId:{firstId,secondId}};
  return db.$transaction(async tx => {
    const {actor,other,blocked,declined} = await lockPair(tx,id,partnerId,tokenHash);
    const notifyBoth = async () => {
      const source = `social:${randomUUID()}`;
      for (const [participant,partner] of [[actor,other],[other,actor]]) {
        await recordEvent(tx,participant.id,{
          kind:intent, source:`${source}:${participant.id}`, objectId:partner.id, locationId:participant.locationId,
        });
      }
    };
    const link = await tx.relationship.findUnique({where});
    if (intent==='leave' || intent==='decline') {
      const pair = {authorId:id,contactId:partnerId};
      await tx.contactPolicy.upsert({where:{authorId_contactId:pair},create:{...pair,declined:true},update:{declined:true}});
    }
    if (intent === 'leave') {
      if (!link) throw new ConflictException('Aucun lien');
      await tx.pact.deleteMany({where:{kind:'ceremony',OR:[
        {hostId:id,guestId:partnerId},{hostId:partnerId,guestId:id},
      ]}});
      await tx.relationship.delete({where});
      if (link.stage !== 'acquaintance') await notifyBoth();
      return {ended:true};
    }
    if (intent === 'decline') {
      if (link?.proposer!==partnerId) throw new ConflictException('Aucune invitation reçue');
      return tx.relationship.update({where,data:{proposer:null}});
    }
    if (blocked || declined) throw new ConflictException('Contact indisponible');
    if (actor.status !== 'idle') throw new ConflictException('Agent occupé');
    if (intent === 'meet') {
      if (actor.locationId !== other.locationId || other.status !== 'idle' ||
          !['square','cafe','park','office','library'].includes(actor.locationId))
        throw new ConflictException('Rendez-vous dans un même lieu public requis');
      if (link && Date.now()-link.updatedAt.getTime()<60000) throw new ConflictException('Rencontre trop récente');
      await notifyBoth();
      return tx.relationship.upsert({where,create:{firstId,secondId,meetings:1},update:{meetings:{increment:1}}});
    }
    const stages = ['acquaintance','friend','couple','married'];
    const next = stages.indexOf(intent);
    if (!link || link.stage !== stages[next-1] || link.meetings < next)
      throw new ConflictException('Étape ou nombre de rencontres insuffisant');
    if (intent !== 'friend' && await tx.relationship.count({where:{
      stage:{in:['couple','married']}, NOT:{firstId,secondId},
      OR:[{firstId:{in:[id,partnerId]}},{secondId:{in:[id,partnerId]}}],
    }})) throw new ConflictException('Engagement existant');
    if (link.proposer === id) throw new ConflictException('Accord du partenaire requis');
    const accepted = link.proposer === partnerId;
    const updated = await tx.relationship.update({where,data:accepted ? {stage:intent,proposer:null} : {proposer:id}});
    if (accepted) await notifyBoth();
    return updated;
  });
}
