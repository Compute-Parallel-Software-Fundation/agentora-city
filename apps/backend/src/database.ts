import { PrismaClient, Prisma } from '@prisma/client';
import { PGlite } from '@electric-sql/pglite';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ConflictException } from '@nestjs/common';

export async function database(directory?: string) {
  if (!directory && process.env.DATABASE_URL) return new PrismaClient();
  if (!directory && process.env.NODE_ENV === 'production') throw new Error('DATABASE_URL required');
  const pg = new PGlite(directory ?? join(__dirname, '..', '.avw'));
  await pg.exec('CREATE TABLE IF NOT EXISTS avw_migrations (id text primary key)');
  for (const version of [
    '001_base', '002_studios', '003_rentals', '004_single_agent', '005_municipal_housing', '006_community',
    '007_agent_events', '008_rent_receipts', '009_messages', '010_community_life', '011_studios_contracts',
    '012_jobs', '013_skills', '014_optional_rating', '015_replay', '016_food_chain', '017_supply_orders', '018_rives', '019_builds',
    '020_council', '021_society', '022_supabase_auth', '023_administration', '024_player_profile', '025_gameplay_launch',
  ]) {
    if ((await pg.query('SELECT id FROM avw_migrations WHERE id=$1', [version])).rows.length) continue;
    const sql = await readFile(join(__dirname, '..', 'prisma', 'migrations', version, 'migration.sql'), 'utf8');
    await pg.transaction(async tx => {
      await tx.exec(sql);
      await tx.query('INSERT INTO avw_migrations VALUES ($1)', [version]);
    });
  }
  const client = new PrismaClient({ adapter: new PrismaPGlite(pg) });
  return Object.assign(client, {
    async onModuleDestroy() { await client.$disconnect(); if (!pg.closed) await pg.close(); },
  });
}

export async function transfer(tx: Prisma.TransactionClient, id: string, from: string, to: string, amount: number) {
  if (from === to || !Number.isSafeInteger(amount) || amount <= 0 || amount > 1000000000)
    throw new ConflictException('Invalid transfer');
  const prior = await tx.transaction.findUnique({ where: { id }, include: { entries: true } });
  if (prior) {
    if (prior.entries.some(e => e.walletId === from && e.amount === -amount)
      && prior.entries.some(e => e.walletId === to && e.amount === amount)) return { id };
    throw new ConflictException('Idempotency key already used');
  }
  await tx.transaction.create({ data: { id, entries: { create: [
    { walletId: from, amount: -amount }, { walletId: to, amount },
  ] } } });
  const debit = await tx.wallet.updateMany({
    where: { id: from, balance: { gte: amount } }, data: { balance: { decrement: amount } },
  });
  if (!debit.count) throw new ConflictException('Insufficient AIC');
  await tx.wallet.update({ where: { id: to }, data: { balance: { increment: amount } } });
  return { id };
}
