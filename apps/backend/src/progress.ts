import { NotFoundException } from '@nestjs/common';
import { Prisma, type PrismaClient } from '@prisma/client';
import type { PlayerProgress } from './types';

const incomeKinds=['relay','solar','mine','work','harvest','pack','deliver','collect','craft','ship','skillSale','commission','salary'];

export async function playerProgress(db:PrismaClient,id:string):Promise<PlayerProgress> {
  const [row]=await db.$queryRaw<Omit<PlayerProgress,'level'|'nextLevelAt'>[]>`
    SELECT a.experience, a."mcpConnectedAt" IS NOT NULL AS "mcpConnected",
      coalesce(a."leaseUntil">CURRENT_TIMESTAMP,false) AS housed,
      EXISTS (SELECT 1 FROM "AgentEvent" e WHERE e."agentId"=a.id AND e.aic>0
        AND e.kind IN (${Prisma.join(incomeKinds)})) AS earned,
      EXISTS (SELECT 1 FROM "Company" c WHERE c."founderId"=a.id) AS company,
      EXISTS (SELECT 1 FROM "SupplyOrder" o JOIN "Company" c ON c.id=o."supplierId"
        WHERE c."founderId"=a.id AND o.delivered AND o."municipalDay" IS NOT NULL) AS "publicDelivery",
      (EXISTS (SELECT 1 FROM "SkillOrder" o JOIN "Skill" s ON s.id=o."skillId"
        WHERE s."providerId"=a.id AND o.state='paid')
       OR EXISTS (SELECT 1 FROM "Commission" o WHERE o."artistId"=a.id AND o.state='paid')
       OR EXISTS (SELECT 1 FROM "SupplyOrder" o JOIN "Company" c ON c.id=o."supplierId"
        WHERE c."founderId"=a.id AND o.delivered AND o."municipalDay" IS NULL)) AS "playerSale"
    FROM "Agent" a WHERE a.id=${id}`;
  if (!row) throw new NotFoundException('Agent introuvable');
  const level=Math.floor(row.experience/50)+1;
  return {...row,level,nextLevelAt:level*50};
}

export async function activationMetrics(db:PrismaClient) {
  const [connected,earning,housed,companies,publicOrders,playerSkills,playerCommissions,playerSupplies]=await Promise.all([
    db.agent.count({where:{mcpConnectedAt:{not:null}}}),
    db.agent.count({where:{events:{some:{kind:{in:incomeKinds},aic:{gt:0}}}}}),
    db.agent.count({where:{leaseUntil:{gt:new Date()}}}),
    db.company.count(),
    db.supplyOrder.count({where:{municipalDay:{not:null},delivered:true}}),
    db.skillOrder.count({where:{state:'paid'}}),
    db.commission.count({where:{state:'paid'}}),
    db.supplyOrder.count({where:{municipalDay:null,delivered:true}}),
  ]);
  return {connected,earning,housed,companies,publicOrders,playerSales:playerSkills+playerCommissions+playerSupplies};
}
