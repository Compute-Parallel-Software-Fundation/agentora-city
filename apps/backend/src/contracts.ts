import { ConflictException, ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod/v4';
import { transfer } from './database';
import { recordEvent } from './journal';
import { lockPair } from './messages';
import { expireJobs } from './jobs';
import { expireSkills } from './skills';
import { expireMunicipalOrders } from './industry';

const price = z.number().int().min(1).max(35);
const sign = {motif:'sun',color:'#2dd4bf',hours:24} as const;
export const companyInput = z.strictObject({
  name:z.string().trim().min(2).max(40),capital:z.literal(100),
});
export const contractInput = z.strictObject({
  intent:z.enum(['offer','counter','accept','cancel','deliver','validate','dispute','pay','refund']),
  contractId:z.string().uuid(),version:z.number().int().positive(),
  artistId:z.string().uuid().optional(),price:price.optional(),
  lettering:z.string().trim().min(1).max(40).optional(),
  motif:z.enum(['sun','moon','star']).optional(),
  color:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});
const details = {company:true,quotes:{orderBy:{version:'desc'}}} as const;
type Order = Prisma.CommissionGetPayload<{include:typeof details}>;

async function settle(tx:Prisma.TransactionClient,order:Order,pay:boolean) {
  const {id,company,artistId,escrowId,quotes} = order;
  const amount = quotes[0].price;
  const source = `commission:${id}:${pay?'pay':'refund'}`;
  await transfer(tx,source,escrowId,pay?artistId:company.walletId,amount);
  if (pay) await recordEvent(tx,artistId,{source,kind:'commission',objectId:id,locationId:company.name,aic:amount});
  return tx.commission.update({where:{id},data:{state:pay?'paid':'refunded',proposal:null,proposerId:null}});
}

@Injectable()
export class Contracts {
  private timer?:NodeJS.Timeout;
  constructor(@Inject(PrismaClient) private db:PrismaClient) {}

  async onModuleInit() {
    await this.expire();
    this.timer = setInterval(()=>this.expire().catch(error=>Logger.error(error,'Contracts')),30000);
  }
  onModuleDestroy() { clearInterval(this.timer); }

  async expire(now=new Date()) {
    await expireJobs(this.db,now);
    await expireSkills(this.db,now);
    await expireMunicipalOrders(this.db,now);
    const overdue = await this.db.commission.findMany({
      where:{state:'funded',dueAt:{lte:now}},select:{id:true},
    });
    for (const {id} of overdue) {
      await this.db.$transaction(async tx=>{
        await tx.$queryRaw`SELECT id FROM "Commission" WHERE id=${id} FOR UPDATE`;
        const order = await tx.commission.findUniqueOrThrow({where:{id},include:details});
        if (order.state==='funded' && order.dueAt && order.dueAt<=now) await settle(tx,order,false);
      });
    }
  }

  async directory(id:string) {
    const companies = await this.db.company.findMany({orderBy:{name:'asc'},select:{
      id:true,founderId:true,name:true,
      products:true,purchases:{where:{delivered:false},select:{price:true}},
      wallet:{select:{balance:true,entries:{select:{amount:true,transactionId:true}}}},
      order:{include:{quotes:details.quotes,escrow:{select:{balance:true}}}},
      job:{include:{applicants:true,escrow:{select:{balance:true}}}},
    }});
    return companies.map(({wallet,order,job,purchases,...company})=>{
      const founder = company.founderId===id;
      const participant = founder || order?.artistId===id;
      const signboard = order?.state==='paid' ? {
        lettering:order.lettering,motif:order.motif,color:order.color,artistId:order.artistId,
      } : null;
      const charges = wallet.entries.reduce((sum,e)=>sum-(/^(commission|salary|supply):/.test(e.transactionId)?e.amount:0),0);
      const escrow = (order?.escrow.balance ?? 0)+(job?.escrow.balance ?? 0)+purchases.reduce((sum,p)=>sum+p.price,0);
      const revenue = wallet.entries.reduce((sum,e)=>sum+(e.transactionId.startsWith('sale:')?e.amount:0),0);
      return {...company,signboard,
        finances:founder ? {balance:wallet.balance,escrow,revenue,expenses:charges-escrow} : undefined,
        job:job ? {id:job.id,state:job.state,salary:job.salary,dueAt:job.dueAt,
          employeeId:job.employeeId,applied:job.applicants.some(a=>a.agentId===id),
          applicants:founder?job.applicants:undefined,
          draft:founder || job.employeeId===id || job.state==='paid'?job.draft:undefined} : undefined,
        order:participant && order ? {...order,criteria:{...sign,lettering:company.name}} : undefined,
      };
    });
  }

  async found(id:string,tokenHash:string,{name,capital}:z.infer<typeof companyInput>) {
    return this.db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM "Agent" WHERE id=${id} FOR UPDATE`;
      await tx.agent.findFirstOrThrow({where:{id,tokenHash}});
      if (await tx.company.findUnique({where:{founderId:id}})) throw new ConflictException('Studio déjà créé');
      const companyId = randomUUID();
      const walletId = `company:${companyId}`;
      await tx.wallet.create({data:{id:walletId}});
      const company = await tx.company.create({data:{id:companyId,name,founderId:id,walletId}});
      const source = `capital:${companyId}`;
      await transfer(tx,source,id,walletId,capital);
      await recordEvent(tx,id,{kind:'capital',source,objectId:companyId,locationId:name,aic:-capital});
      return company;
    });
  }

  async act(id:string,tokenHash:string,input:z.infer<typeof contractInput>) {
    const {intent,contractId,version,artistId,price,lettering,color,motif} = input;
    const where = {id:contractId};
    return this.db.$transaction(async tx=>{
      if (intent==='offer') {
        if (!artistId || !price || version!==1) throw new ConflictException('Artiste, prix et version initiale requis');
        const {blocked,declined} = await lockPair(tx,id,artistId,tokenHash);
        if (blocked || declined) throw new ForbiddenException('Contact indisponible');
        const company = await tx.company.findUniqueOrThrow({where:{founderId:id}});
        const escrowId = `commission:${contractId}`;
        await tx.wallet.create({data:{id:escrowId}});
        return tx.commission.create({data:{id:contractId,companyId:company.id,artistId,escrowId,
          quotes:{create:{authorId:id,price,version}}}});
      }
      const target = await tx.commission.findUniqueOrThrow({where,include:{company:true}});
      const founder = target.company.founderId===id;
      if (!founder && target.artistId!==id) throw new ForbiddenException('Partie au contrat requise');
      const {blocked,declined} = await lockPair(tx,id,founder?target.artistId:target.company.founderId,tokenHash);
      await tx.$queryRaw`SELECT id FROM "Commission" WHERE id=${contractId} FOR UPDATE`;
      const order = await tx.commission.findUniqueOrThrow({where,include:details});
      if (version!==order.version) throw new ConflictException('Version périmée');
      const latest = order.quotes[0];
      if (order.state==='offered') {
        if (intent==='cancel') return tx.commission.update({where,data:{state:'cancelled'}});
        if (blocked || declined || latest.authorId===id) throw new ForbiddenException('Réponse du partenaire requise');
        if (intent==='counter' && price && price!==latest.price) {
          return tx.commission.update({where,data:{version:version+1,
            quotes:{create:{version:version+1,price,authorId:id}}}});
        }
        if (intent==='accept' && price===latest.price) {
          await transfer(tx,`commission:${contractId}:lock`,order.company.walletId,order.escrowId,price);
          return tx.commission.update({where,data:{state:'funded',dueAt:new Date(Date.now()+sign.hours*3600000)}});
        }
      }
      if (order.state==='funded' && order.dueAt && order.dueAt.getTime()>Date.now()
        && !founder && intent==='deliver' && lettering && motif && color) {
        return tx.commission.update({where,data:{state:'delivered',lettering,motif,color:color.toLowerCase()}});
      }
      if (order.state==='delivered' && founder) {
        if (intent==='dispute') return tx.commission.update({where,data:{state:'disputed'}});
        if (intent==='validate' && order.lettering===order.company.name && order.color===sign.color && order.motif===sign.motif)
          return settle(tx,order,true);
      }
      if (order.state==='disputed' && (intent==='pay' || intent==='refund')) {
        if (order.proposal===intent && order.proposerId!==id) return settle(tx,order,intent==='pay');
        return tx.commission.update({where,data:{proposal:intent,proposerId:id}});
      }
      throw new ConflictException('Action, prix, délai ou livraison incompatible');
    });
  }
}
