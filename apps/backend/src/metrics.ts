import { PrismaClient } from '@prisma/client';

export async function countUsage(db: PrismaClient, field: 'pageViews' | 'logins' | 'mcpRequests') {
  const day = new Date().toISOString().slice(0, 10);
  await db.usageDay.upsert({
    where: { day }, create: { day, [field]: 1 }, update: { [field]: { increment: 1 } },
  });
}
