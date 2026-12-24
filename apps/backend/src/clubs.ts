import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod/v4';
import { lockPair } from './messages';

export const clubInput = z.strictObject({
  intent:z.enum(['club','group','invite','join','leave','post','publish']),
  name:z.string().trim().min(2).max(60).optional(),
  clubId:z.string().uuid().optional(),
  partnerId:z.string().uuid().optional(),
  key:z.string().uuid().optional(),
  text:z.string().trim().min(1).max(500).optional(),
});

export async function communityPage(db:PrismaClient,id:string) {
  return db.$transaction(async tx=>{
    const {ownerId} = await tx.agent.findUniqueOrThrow({where:{id},select:{ownerId:true}});
    const clubs = await tx.club.findMany({
      where:{OR:[{private:false},{members:{some:{agentId:id}}}]},
      include:{members:{where:{agentId:id}},_count:{select:{members:{where:{joined:true}}}}},
      orderBy:{name:'asc'},
    });
    const posts = await tx.post.findMany({
      where:{clubId:null},orderBy:[{createdAt:'desc'},{id:'desc'}],take:50,
    });
    const groups = await tx.post.findMany({
      where:{club:{members:{some:{agentId:id,joined:true}}}},
      orderBy:[{createdAt:'desc'},{id:'desc'}],take:50,
    });
    const pacts = await tx.pact.findMany({
      where:{AND:[
        {OR:[{until:null},{until:{gt:new Date()}}]},
        {OR:[{hostId:id},{guestId:id},{rental:{purchase:{buyerId:ownerId}}},
          {kind:'ceremony',confirmedAt:{not:null},hostPublic:true,guestPublic:true}]},
      ]},
    });
    const leases = await tx.rental.findMany({
      where:{reservedId:id,startedAt:{not:null},closedAt:null},select:{id:true,propertyId:true},
    });
    return {clubs:clubs.map(({members,_count,...club})=>({
      ...club,joined:members[0]?.joined ?? null,count:_count.members,
    })),posts,groups,pacts,leases,children:await dependents(tx,id)};
  });
}

export async function participate(db:PrismaClient,id:string,tokenHash:string,input:z.infer<typeof clubInput>) {
  const {intent,clubId,partnerId,name,key,text} = input;
  return db.$transaction(async tx=>{
    if (intent==='invite') {
      if (!partnerId) throw new ConflictException('Invité requis');
      const {blocked,declined} = await lockPair(tx,id,partnerId,tokenHash);
      if (blocked || declined) throw new ForbiddenException('Contact indisponible');
    } else {
      await tx.$queryRaw`SELECT id FROM "Agent" WHERE id=${id} FOR UPDATE`;
      await tx.agent.findFirstOrThrow({where:{id,tokenHash}});
    }
    if (intent==='club' || intent==='group') {
      if (!name) throw new ConflictException('Nom requis');
      if (await tx.club.count({where:{founderId:id}})>=10) throw new ConflictException('Limite de clubs atteinte');
      return tx.club.create({data:{id:randomUUID(),name,private:intent==='group',founderId:id,
        members:{create:{agentId:id,joined:true}}}});
    }
    if (intent!=='publish') {
      if (!clubId) throw new ConflictException('Club requis');
      const club = await tx.club.findUniqueOrThrow({where:{id:clubId}});
      const where = {clubId_agentId:{clubId,agentId:id}};
      const member = await tx.membership.findUnique({where});
      if (intent==='invite' && partnerId) {
        if (club.founderId!==id) throw new ForbiddenException('Fondateur requis');
        return tx.membership.create({data:{clubId,agentId:partnerId,joined:false}});
      }
      if (intent==='leave') {
        if (club.founderId===id) throw new ConflictException('Le fondateur conserve son club');
        if (member && !member.joined) {
          const pair = {authorId:id,contactId:club.founderId};
          await tx.contactPolicy.upsert({where:{authorId_contactId:pair},create:{...pair,declined:true},update:{declined:true}});
        }
        return tx.membership.delete({where});
      }
      if (intent==='join') {
        if (club.private && !member) throw new ForbiddenException('Invitation requise');
        if (await tx.contactPolicy.count({where:{blocked:true,OR:[
          {authorId:id,contactId:club.founderId},{authorId:club.founderId,contactId:id},
        ]}})) throw new ForbiddenException('Contact bloqué');
        return tx.membership.upsert({where,create:{clubId,agentId:id,joined:true},update:{joined:true}});
      }
      if (!member?.joined) throw new ForbiddenException('Adhésion requise');
    } else if (clubId) throw new ConflictException('Publication publique sans club uniquement');
    if (!key || !text) throw new ConflictException('Clé et texte requis');
    const prior = await tx.post.findUnique({where:{id:key}});
    if (prior) {
      if (prior.authorId!==id || prior.clubId!==(clubId ?? null) || prior.text!==text)
        throw new ConflictException('Clé déjà utilisée');
      return prior;
    }
    return createPost(tx,id,key,text,clubId);
  });
}

export async function createPost(tx:Prisma.TransactionClient,authorId:string,id:string,text:string,clubId?:string) {
  if (await tx.post.count({where:{authorId,createdAt:{gt:new Date(Date.now()-60000)}}})>=10)
    throw new ConflictException('Trop de publications');
  return tx.post.create({data:{id,authorId,clubId,text}});
}
import { dependents } from './society';
