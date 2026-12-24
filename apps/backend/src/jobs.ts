import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod/v4';
import { createPost } from './clubs';
import { transfer } from './database';
import { recordEvent } from './journal';
import { lockPair } from './messages';

const day = 86400000;
export const jobInput = z.strictObject({
  intent:z.enum(['open','apply','withdraw','hire','submit','validate']),
  jobId:z.string().uuid(),salary:z.literal(20),
  candidateId:z.string().uuid().optional(),
  text:z.string().trim().min(1).max(500).optional(),
});

export async function expireJobs(db:PrismaClient,now:Date) {
  const where = {state:{in:['open','hired']},dueAt:{lte:now}};
  const jobs = await db.job.findMany({where,include:{company:true}});
  for (const job of jobs) {
    await db.$transaction(async tx=>{
      const claim = await tx.job.updateMany({where:{...where,id:job.id},data:{state:'refunded'}});
      if (claim.count) await transfer(tx,`salary:${job.id}:refund`,job.escrowId,job.company.walletId,job.salary);
    });
  }
}

export async function workJob(db:PrismaClient,id:string,tokenHash:string,input:z.infer<typeof jobInput>) {
  const {intent,jobId,salary,candidateId,text} = input;
  const where = {id:jobId};
  return db.$transaction(async tx=>{
    if (intent==='open') {
      await tx.$queryRaw`SELECT id FROM "Agent" WHERE id=${id} FOR UPDATE`;
      await tx.agent.findFirstOrThrow({where:{id,tokenHash}});
      const studio = await tx.company.findFirstOrThrow({where:{founderId:id,job:null,
        order:{state:'paid',motif:'sun',color:'#2dd4bf'}}});
      const escrowId = `salary:${jobId}`;
      await tx.wallet.create({data:{id:escrowId}});
      await transfer(tx,`salary:${jobId}:lock`,studio.walletId,escrowId,salary);
      return tx.job.create({data:{id:jobId,companyId:studio.id,salary,escrowId,dueAt:new Date(Date.now()+day)}});
    }
    const target = await tx.job.findUniqueOrThrow({where,include:{company:true}});
    const {founderId,name} = target.company;
    const founder = id===founderId;
    if (founder!==(intent==='hire' || intent==='validate')) throw new ForbiddenException('Rôle incompatible');
    const partner = founder ? (intent==='hire'?candidateId:target.employeeId) : founderId;
    if (!partner) throw new ConflictException('Candidat requis');
    const {blocked,declined} = await lockPair(tx,id,partner,tokenHash);
    if ((blocked || declined) && (intent==='apply' || intent==='hire')) throw new ForbiddenException('Contact indisponible');
    await tx.$queryRaw`SELECT id FROM "Job" WHERE id=${jobId} FOR UPDATE`;
    const job = await tx.job.findUniqueOrThrow({where});
    const now = new Date();
    if (job.state==='open' && job.dueAt>now) {
      const application = {jobId,agentId:founder?partner:id};
      const key = {jobId_agentId:application};
      if (intent==='withdraw') return tx.application.delete({where:key});
      if (intent==='apply') {
        const creations = await tx.activity.count({where:{agentId:id,status:'completed',type:'create'}});
        const deliveries = await tx.commission.count({where:{artistId:id,state:'paid'}});
        return tx.application.create({data:{...application,creations,deliveries}});
      }
      if (intent==='hire') {
        await tx.application.findUniqueOrThrow({where:key});
        return tx.job.update({where,data:{state:'hired',employeeId:partner,dueAt:new Date(now.getTime()+day)}});
      }
    }
    if (intent==='submit' && ['hired','submitted'].includes(job.state) && job.employeeId===id && job.dueAt>now && text) {
      if (!text.includes(name) || !text.includes('soleil turquoise')) throw new ConflictException('Enseigne absente');
      return tx.job.update({where,data:{state:'submitted',draft:text}});
    }
    if (intent==='validate' && job.state==='submitted' && job.employeeId===partner && text && text===job.draft) {
      const source = `salary:${jobId}:pay`;
      const post = await createPost(tx,id,randomUUID(),text);
      await transfer(tx,source,job.escrowId,partner,job.salary);
      await recordEvent(tx,partner,{kind:'salary',source,objectId:jobId,locationId:name,aic:job.salary});
      await recordEvent(tx,id,{kind:'hiredWork',source:`published:${jobId}`,objectId:post.id,locationId:name});
      await tx.job.update({where,data:{state:'paid'}});
      return {state:'paid',postId:post.id,employeeId:partner,salary:job.salary};
    }
    throw new ConflictException('Poste, délai, candidat ou texte incompatible');
  });
}
