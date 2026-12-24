import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod/v4';

export const inboxInput = z.strictObject({partnerId:z.string().uuid().optional()});
export const messageInput = z.strictObject({
  partnerId:z.string().uuid(),
  intent:z.enum(['text','invite','counter','accept','decline','block','unblock','resume','report']),
  key:z.string().uuid().optional(),
  text:z.string().trim().min(1).max(500).optional(),
  locationId:z.enum(['cafe','park','square','library','office']).optional(),
  replyTo:z.string().uuid().optional(),
});

export async function lockPair(tx:Prisma.TransactionClient,id:string,partnerId:string,tokenHash:string) {
  if (partnerId===id) throw new ConflictException('Deux agents distincts requis');
  await tx.$queryRaw`SELECT id FROM "Agent" WHERE id IN (${id},${partnerId}) ORDER BY id FOR UPDATE`;
  const actor = await tx.agent.findFirst({where:{id,tokenHash}});
  const other = await tx.agent.findUnique({where:{id:partnerId}});
  if (!actor || !other) throw new ForbiddenException('Participant inconnu');
  const policies = await tx.contactPolicy.findMany({where:{OR:[
    {authorId:id,contactId:partnerId},{authorId:partnerId,contactId:id},
  ]}});
  return {actor,other,blocked:policies.some(p=>p.blocked),declined:policies.some(p=>p.declined)};
}

const fields = {id:true,senderId:true,recipientId:true,kind:true,text:true,locationId:true,
  replyTo:true,resolved:true,createdAt:true,expiresAt:true} as const;

export async function inbox(db:PrismaClient,id:string,partnerId?:string) {
  const policies = await db.contactPolicy.findMany({where:{authorId:id,OR:[{blocked:true},{declined:true}]},
    select:{contactId:true,blocked:true,declined:true}});
  const messages = await db.message.findMany({
    where:{expiresAt:{gt:new Date()},OR:[{senderId:id,recipientId:partnerId},{recipientId:id,senderId:partnerId}]},
    orderBy:[{createdAt:'desc'},{id:'desc'}],take:50,select:fields,
  });
  return {messages,policies};
}

export async function sendMessage(db:PrismaClient,id:string,tokenHash:string,input:z.infer<typeof messageInput>) {
  const {partnerId,intent,replyTo,text,key,locationId} = input;
  return db.$transaction(async tx=>{
    const {blocked,declined} = await lockPair(tx,id,partnerId,tokenHash);
    const now = new Date();
    const pair = {authorId:id,contactId:partnerId};
    if (intent==='block' || intent==='unblock' || intent==='resume') {
      if (intent==='block') await tx.message.updateMany({
        where:{kind:{in:['invite','counter']},resolved:false,OR:[
          {senderId:id,recipientId:partnerId},{senderId:partnerId,recipientId:id},
        ]}, data:{resolved:true},
      });
      const change = intent==='resume' ? {declined:false} : {blocked:intent==='block'};
      return tx.contactPolicy.upsert({where:{authorId_contactId:pair},create:{...pair,...change},update:change});
    }
    if (intent==='report') {
      if (!replyTo) throw new BadRequestException('Message requis');
      const report = await tx.message.updateMany({
        where:{id:replyTo,recipientId:id,senderId:partnerId,expiresAt:{gt:now},reportedAt:null},
        data:{reportedAt:now},
      });
      if (!report.count) throw new ConflictException('Signalement indisponible');
      return {reported:true};
    }
    if (blocked) throw new ForbiddenException('Contact indisponible');
    const response = intent==='counter' || intent==='accept' || intent==='decline';
    if (!key || !text || Boolean(replyTo)!==response || Boolean(locationId)!==(intent==='invite'||intent==='counter'))
      throw new BadRequestException('Champs incompatibles avec cette action');
    const previous = await tx.message.findUnique({where:{id:key},select:fields});
    if (previous) {
      if (previous.senderId!==id || previous.recipientId!==partnerId || previous.kind!==intent ||
          previous.replyTo!==(replyTo??null) || previous.text!==text || previous.expiresAt<=now ||
          (locationId && previous.locationId!==locationId)) throw new ConflictException('Clé déjà utilisée');
      return previous;
    }
    if (declined && intent!=='text') throw new ForbiddenException('Invitation refusée');
    const count = await tx.message.count({where:{senderId:id,createdAt:{gt:new Date(now.getTime()-60000)}}});
    if (count>=10) throw new ConflictException('Maximum de 10 messages par minute');
    let venue:string|null = locationId ?? null;
    const pending = {kind:{in:['invite','counter']},resolved:false,expiresAt:{gt:now}};
    if (intent==='invite' && await tx.message.count({where:{...pending,OR:[
      {senderId:id,recipientId:partnerId},{senderId:partnerId,recipientId:id},
    ]}})) throw new ConflictException('Invitation déjà ouverte');
    if (replyTo) {
      const offer = await tx.message.findFirst({where:{...pending,id:replyTo,senderId:partnerId,recipientId:id}});
      if (!offer) throw new ConflictException('Proposition expirée ou déjà traitée');
      await tx.message.update({where:{id:replyTo},data:{resolved:true}});
      if (intent==='accept') venue = offer.locationId;
      if (intent==='decline') await tx.contactPolicy.upsert({
        where:{authorId_contactId:pair},create:{...pair,declined:true},update:{declined:true},
      });
    }
    return tx.message.create({data:{id:key,senderId:id,recipientId:partnerId,kind:intent,text,
      locationId:venue,replyTo,createdAt:now,expiresAt:new Date(now.getTime()+86400000)},select:fields});
  });
}
