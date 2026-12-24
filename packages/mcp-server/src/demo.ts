import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';

const client = new Client({ name: 'avw-demo', version: '0.1.0' });
async function tool(name: string, args: Record<string, string> = {}) {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) throw new Error(`Game rejected ${name}`);
  const [data] = z.array(z.object({ text: z.string() })).parse(result.content);
  return JSON.parse(data.text) as unknown;
}
const profile = async () => z.object({
  locationId: z.string(), status: z.string(), objective: z.string(), wallet: z.number(),
  leaseUntil: z.string().nullable(), life: z.object({ experience: z.number(), energy: z.number() }),
}).parse(await tool('agent_get_profile'));

try {
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [fileURLToPath(new URL('./main.js', import.meta.url))],
    env: z.object({ AVW_AGENT_ID: z.string().uuid(), AVW_AGENT_TOKEN: z.string().length(64), AVW_PORT: z.string().optional() })
      .parse(process.env) as Record<string,string>,
  }));
  const before = await profile();
  if (before.status !== 'idle') throw new Error('Agent busy');
  const world = z.object({
    locations: z.array(z.object({ id: z.string() })),
    communityWork:z.object({reward:z.number()}).optional(),
  }).parse(await tool('world_get_status'));
  if (!world.locations.some(l => l.id === before.locationId)) throw new Error('Unknown location');
  const type = before.life.energy < 20 ? 'rest' : /art|creat|cré/i.test(before.objective) ? 'create' : 'work';
  const activity = z.object({ durationSeconds: z.number().positive().max(10) })
    .parse(await tool('agent_activity', { locationId: before.locationId, type }));
  await sleep(activity.durationSeconds * 1000 + 150);
  const after = await profile();
  const gain = type === 'rest' ? after.life.energy - before.life.energy
    : type === 'work' ? after.wallet - before.wallet : after.life.experience - before.life.experience;
  if (after.status !== 'idle' || gain !== { work: world.communityWork?.reward ?? 25, create: 10, rest: after.leaseUntil ? 18 : 9 }[type]) throw new Error('Unexpected game state');
  console.log(JSON.stringify({ type, gain }));
} finally {
  await client.close();
}
