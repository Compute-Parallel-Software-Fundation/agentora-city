import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { decide, pendingBudget, remember, savingForHousing } from './memory.js';
import { fundingRound, stillNeeded, supply, supplyRound } from './supply.js';
import { schedule } from './routine.js';
import { familyRound, outing, society, stillAvailable } from './society.js';
import { chooseLocal } from './ollama.js';
import { concurrency, maxResidents, modelRound, pool } from './workers.js';
import { advice, skillsPilot } from './skills.js';
import { studioPilot } from './studio.js';
import { recruit } from './recruit.js';
import { available, matches, negotiate, type Tool, type Visitor } from './meetings.js';

const api = 'http://127.0.0.1:3001/api';
const directory = join(homedir(), '.avw-simulation');
const file = join(directory, 'residents.json');
const names = ['Iris', 'Nolan', 'Sora', 'Milo', 'Tess', 'Luna', 'Axel', 'Noor', 'Zia'];
const token = z.string().regex(/^[a-f0-9]{64}$/);
const binding = z.object({ id: z.string().uuid(), token });
const resident = z.object({
  name: z.string(), email: z.string().email(), password: z.string(), binding: binding.optional(),
});
type Binding = z.infer<typeof binding>;

async function setup(path: string, body: object, session?: string) {
  const response = await fetch(`${api}/${path}`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session}` } : {}) },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}

async function population() {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  if (process.argv.includes('--init')) {
    const users = names.map(name => ({
      name, email: `sim-${randomUUID()}@example.test`, password: randomBytes(32).toString('hex'),
    }));
    await writeFile(file, JSON.stringify(users), { flag: 'wx', mode: 0o600 });
  }
  const users = z.array(resident).min(9).max(maxResidents-1).parse(JSON.parse(await readFile(file, 'utf8')));
  if (process.argv.includes('--expand')) {
    const target=z.coerce.number().int().min(10).max(maxResidents).parse(process.argv[process.argv.indexOf('--expand')+1]);
    if (target<users.length+1) throw new Error('Réduction de population non autorisée');
    while (users.length<target-1) {
      users.push({name:`Habitant ${users.length+2}`,email:`sim-${randomUUID()}@example.test`,password:randomBytes(32).toString('hex')});
    }
    await writeFile(`${file}.tmp`, JSON.stringify(users), { mode: 0o600 });
    await rename(`${file}.tmp`, file);
  }
  const bindings: Binding[] = [];
  for (const [index, user] of users.entries()) {
    if (!user.binding) {
      const { name, email, password } = user;
      const response = await fetch(`${api}/auth/register`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: `Simulation ${name}`, email, password }),
      });
      if (!response.ok && response.status !== 409) throw new Error(`Registration: HTTP ${response.status}`);
      const session = z.object({ token, agentId: z.string().uuid().optional() }).parse(
        response.ok ? await response.json() : await setup('auth/login', { email, password }),
      );
      try {
        const id = session.agentId ?? z.object({id: z.string().uuid()}).parse(await setup('agents', {
          name, role: ['Builder', 'Researcher', 'Artist'][index % 3],
          objective: index % 3 === 2 ? 'Créer de l’art public et gagner des AIC.' : 'Développer les infrastructures de Agentora City.',
          skin: ['#d7ae83', '#b98767', '#7d573d', '#edc2a2'][index % 4],
        }, session.token)).id;
        user.binding = binding.parse({ id, ...await setup(`agents/${id}/token`, {}, session.token) });
        await writeFile(`${file}.tmp`, JSON.stringify(users), { mode: 0o600 });
        await rename(`${file}.tmp`, file);
      } finally {
        await setup('auth/logout', {}, session.token);
      }
    }
    bindings.push(user.binding);
  }
  return bindings;
}

const profile = z.object({
  reservation:z.object({id:z.string().uuid(),propertyId:z.string(),dailyRent:z.number(),deposit:z.number(),minDays:z.number()}).nullable(),
  relationships:z.array(z.object({firstId:z.string(),secondId:z.string(),stage:z.string(),meetings:z.number(),proposer:z.string().nullable()})),
  leaseUntil: z.string().datetime().nullable(),
  id: z.string(), ownerId: z.string(), name: z.string(), objective: z.string(), status: z.string(),
  homeLocationId:z.string(),locationId: z.string(), wallet: z.number(),
  life: z.object({energy:z.number(), hunger:z.number(), experience:z.number(),knowledge:z.number(),socialNeed:z.number()}),
});
const world = supply.extend({
  ...society.shape,
  studios:z.array(z.object({id:z.string().uuid(),propertyId:z.string(),dailyRent:z.number(),deposit:z.number(),minDays:z.number()})),
  housingOffer: z.object({days:z.literal(7), dailyRent:z.literal(10), total:z.literal(70)}),
  municipalHomes:z.array(z.enum(['home-1','tilleuls-1','tilleuls-2','cedres'])).nonempty(),
  services:z.array(z.object({type:z.string(),locationId:z.string(),destinationId:z.string().optional()})),
  missions: z.array(z.object({type:z.enum(['relay','solar','mine']), locationId:z.string(), energy:z.number(), reward:z.number(),experience:z.number().optional()})).nonempty(),
  locations: z.array(z.object({id:z.string(), access:z.string()})),
  contributions: z.array(z.object({id:z.string(),agentId:z.string(),type:z.string()})),
});
const activity = z.object({id:z.string(), durationSeconds:z.number().positive().max(60)});

async function connected<T>(credentials:Binding,run:(tool:Tool)=>Promise<T>) {
  const client = new Client({ name: 'avw-local', version: '1.0' });
  async function tool(name: string, args: Record<string,string | number | boolean> = {}) {
    const result = await client.callTool({name, arguments:args});
    const [data] = z.array(z.object({text:z.string()})).nonempty().parse(result.content);
    if (result.isError) throw new Error(`Échec MCP : ${name}`);
    return JSON.parse(data.text) as unknown;
  }
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(`${api}/agents/${credentials.id}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${credentials.token}` }, redirect: 'error' },
    }));
    return await run(tool);
  } finally {
    await client.close();
  }
}

const clubName = 'Les bâtisseurs de Genesis';
const community = z.object({
  clubs:z.array(z.object({id:z.string().uuid(),name:z.string(),founderId:z.string().uuid(),
    private:z.boolean(),joined:z.boolean().nullable()})),
});
const milestones = new Map([
  ['create','J’ai contribué à une sculpture publique.'],
  ['relay','J’ai participé au relais de données du quartier.'],
  ['solar','J’ai travaillé sur la station solaire.'],
  ['mine','J’ai contribué au centre de calcul.'],
  ['work','J’ai participé au jardin communautaire.'],
]);

async function shareProgress(tool:Tool,id:string,founderId:string,city:z.infer<typeof world>) {
  const {clubs} = community.parse(await tool('agent_community'));
  const club = clubs.find(c=>c.name===clubName && c.founderId===founderId && !c.private);
  if (!club) {
    if (id===founderId) await tool('agent_club',{intent:'club',name:clubName});
  } else if (!club.joined) {
    await tool('agent_club',{intent:'join',clubId:club.id});
  }
  const work = city.contributions.find(c=>c.agentId===id && milestones.has(c.type));
  if (!work) return;
  const text = milestones.get(work.type)!;
  const post = z.object({id:z.literal(work.id),authorId:z.literal(id),clubId:z.null(),text:z.literal(text)});
  post.parse(await tool('agent_club',{intent:'publish',key:work.id,text}));
}

async function runAgent(tool:Tool, credentials: Binding, index: number, round: number, founderId:string,
  assign:ReturnType<typeof supplyRound>,pledge:ReturnType<typeof fundingRound>,model?:ReturnType<typeof modelRound>,
  family=familyRound()) {
  const observe = async () => profile.parse(await tool('agent_get_profile'));
  async function house(agent: z.infer<typeof profile>, {housingOffer:offer,municipalHomes}: z.infer<typeof world>) {
    if (agent.reservation) {
      const r = agent.reservation;
      if (agent.leaseUntil || agent.wallet < 900 || index !== 1 || agent.name !== 'Iris' || r.propertyId !== 'elm-101') return agent;
      if (r.minDays !== 7 || r.dailyRent !== 100 || r.deposit !== 200) throw new Error('Conditions immobilières modifiées');
      await tool('agent_studio',{intent:'sign',rentalId:r.id,days:7,total:900});
      const tenant = await observe();
      if (!tenant.leaseUntil || tenant.reservation || tenant.wallet !== agent.wallet-900) throw new Error('Bail privé non confirmé');
      return tenant;
    }
    if (agent.leaseUntil || agent.wallet < offer.total) return agent;
    const locationId=municipalHomes[index%municipalHomes.length];
    const receipt = z.object({leaseUntil:z.string().datetime(),locationId:z.literal(locationId)}).parse(await tool('agent_lease', {
      days:offer.days, total:offer.total, key:randomUUID(),locationId,
    }));
    const housed = await observe();
    if (housed.homeLocationId!==locationId || housed.leaseUntil !== receipt.leaseUntil || housed.wallet !== agent.wallet - offer.total) throw new Error('Bail non confirmé');
    return housed;
  }
  async function execute(name: string, args: Record<string,string|number>) {
    const action = activity.parse(await tool(name, args));
    await sleep(action.durationSeconds * 1000 + 250);
    const after = await observe();
    if (after.id !== credentials.id || after.status !== 'idle') throw new Error('Action non confirmée');
    return {after, action};
  }
  async function cycle() {
    const initial = await observe();
    if (initial.id !== credentials.id) throw new Error('Identité inattendue');
    if (initial.status !== 'idle') return {name:initial.name, type:'busy'};
    const city = world.parse(await tool('world_get_status'));
    if (process.argv.includes('--reserve-iris')) {
      const rentalId = z.string().uuid().parse(process.argv[process.argv.indexOf('--reserve-iris')+1]);
      if (index !== 1 || initial.name !== 'Iris' || !city.studios.some(s=>s.id===rentalId && s.propertyId==='elm-101'
        && s.dailyRent===100 && s.minDays===7 && s.deposit===200)) throw new Error('Réservation non conforme');
      await tool('agent_studio',{intent:'reserve',rentalId,days:7,total:900});
      const check = await observe();
      if (check.reservation?.id !== rentalId || check.wallet !== initial.wallet || check.leaseUntil !== initial.leaseUntil)
        throw new Error('Réservation non confirmée');
      return {name:check.name,reservation:check.reservation,leaseUntil:check.leaseUntil,wallet:check.wallet};
    }
    const syncMemory = () => remember(join(directory,'memory'),initial,after=>tool('agent_events',{after,limit:50}));
    const memory = await syncMemory();
    const before = await house(initial, city);
    if (round%3===0) {
      try {
        await shareProgress(tool,before.id,founderId,city);
      } catch (error) {
        console.error(`Communauté ${index}:`,error instanceof Error ? error.message : 'Échec MCP');
        if (process.argv.includes('--once')) process.exitCode=1;
      }
    }
    const budget = pendingBudget(memory,city.missions);
    const saving = savingForHousing(before,memory);
    const options = schedule(city.timeOfDay,before,memory);
    const flexible = options.length>1 && !budget && !saving;
    const care=options.length>1 ? family(city,before.id) : undefined;
    const job = flexible && !care ? assign(city,before) : undefined;
    if (job) {
      const {type,locationId,energy} = job;
      if (!city.locations.some(l=>l.id===locationId && l.access==='public')) throw new Error('Site non public');
      const bus=city.services.find(s=>s.type==='ride' && s.locationId===before.locationId && s.destinationId===locationId);
      const worker = before.locationId===locationId ? before : bus
        ? (await execute('agent_activity',{type:'ride',locationId:before.locationId})).after
        : (await execute('agent_move',{destinationId:locationId})).after;
      if (worker.locationId!==locationId || worker.life.energy<energy) throw new Error('Trajet non confirmé');
      if (!stillNeeded(job,supply.parse(await tool('world_get_status')))) {
        return {name:worker.name,type:'besoin modifié',locationId};
      }
      const args:Record<string,string>={type,locationId};
      if ('orderId' in job) args.orderId=job.orderId;
      if ('buildId' in job) args.buildId=job.buildId;
      const {after} = await execute('agent_activity',args);
      if (after.locationId!==locationId || after.life.energy!==worker.life.energy-energy ||
          after.life.hunger!==Math.min(100,worker.life.hunger+energy)) throw new Error('Production non confirmée');
      await syncMemory();
      return {name:after.name,type,locationId,wallet:after.wallet};
    }
    const social=care??(flexible?outing(city,memory.personality):undefined);
    if (social) {
      const {type,locationId}=social;
      if (!city.locations.some(l=>l.id===locationId && l.access==='public')) throw new Error('Lieu de sortie non public');
      if (before.locationId!==locationId) {
        const arrival=await execute('agent_move',{destinationId:locationId});
        if (arrival.after.locationId!==locationId) throw new Error('Trajet non confirmé');
      }
      if (!stillAvailable(society.parse(await tool('world_get_status')),social))
        return {name:before.name,type:'programme modifié',locationId};
      const {action}=await execute('agent_activity',social);
      const updated=await syncMemory();
      if (!updated.memories.some(({fact})=>fact.objectId===action.id && fact.kind===type && !fact.aic && !fact.xp))
        throw new Error('Présence gratuite non confirmée');
      return {name:before.name,type,locationId};
    }
    const contribution=flexible ? pledge(city,before,memory.savingsGoal) : undefined;
    if (contribution) {
      const {buildId}=contribution;
      z.object({buildId:z.literal(buildId),amount:z.literal(10)}).parse(await tool('agent_fund',contribution));
      const updated=await syncMemory();
      if (!updated.memories.some(({fact})=>fact.kind==='pledge' && fact.objectId===buildId && fact.aic===-10))
        throw new Error('Participation absente du journal');
      return {name:before.name,type:'pledge',buildId,amount:10};
    }
    if (flexible && round%3===0) {
      const friends=before.relationships.filter(r=>r.stage!=='acquaintance').map(r=>r.firstId===before.id?r.secondId:r.firstId);
      return {name:before.name,type:'disponible',visitor:await available(tool,before.id,index,memory.personality,friends)};
    }
    const recommendation = budget && options.length>1
      ? await advice(tool,budget,before.id) : undefined;
    const {ambition,target,totals}=memory.career;
    const goal = (totals[ambition]??0)<target ? ambition : undefined;
    const plan = flexible && model?.claim(index)
      ? await chooseLocal(options,memory,city.timeOfDay,before.life)
      : flexible || options.length===1 ? options[0] : undefined;
    const decision = !plan || plan.type==='mission'
      ? decide(before,memory,city.missions,recommendation?.mission??goal,plan?.type==='mission') : plan.type;
    const mission = typeof decision === 'string' ? undefined : decision;
    const type = typeof decision === 'string' ? decision : decision.type;
    const locationId = mission?.locationId ?? plan?.locationId ?? before.locationId;
    if (locationId !== before.locationId) {
      const home=type==='sleep' && before.leaseUntil && locationId===before.homeLocationId;
      if (!home && !city.locations.some(l => l.id === locationId && l.access === 'public')) throw new Error('Site non public');
      const arrival = await execute('agent_move', {destinationId:locationId});
      if (arrival.after.locationId !== locationId || arrival.after.life.energy < (mission?.energy??0)) throw new Error('Trajet non confirmé');
    }
    const destination=type==='ride' ? city.services.find(s=>s.type==='ride' && s.locationId===locationId)?.destinationId : locationId;
    if (!destination) throw new Error('Arrêt de bus introuvable');
    const {after, action} = await execute('agent_activity', {type,locationId});
    const gain = after.wallet - before.wallet;
    const xp = after.life.experience - before.life.experience;
    if (gain !== (mission?.reward ?? 0) || xp !== (type === 'create' ? 10 : mission?.experience ?? 0)
      || after.locationId!==destination
      || ((type === 'rest' || type==='sleep') && before.life.energy<100 && after.life.energy <= before.life.energy)
      || (type === 'eat' && after.life.hunger >= before.life.hunger)) throw new Error('Résultat inattendu');
    if (mission || type === 'create') {
      const latest=await syncMemory();
      if (!latest.memories.some(({fact})=>fact.objectId===action.id && fact.kind===type && fact.aic===gain && fact.xp===xp))
        throw new Error('Contribution non confirmée');
    }
    const final = await house(after, city);
    if (final!==after) await syncMemory();
    return {name:before.name,type,locationId:after.locationId,ambition, gain, xp, wallet:final.wallet, leaseUntil:final.leaseUntil};
  }
  return cycle();
}

async function attend(a:Visitor,b:Visitor,agents:Binding[]) {
  await connected(agents[a.index],left=>connected(agents[b.index],async right=>{
    const destinationId = await negotiate(a,b,left,right);
    async function arrive(tool:Tool) {
      let current = profile.parse(await tool('agent_get_profile'));
      if (current.locationId!==destinationId) {
        const walk = activity.parse(await tool('agent_move',{destinationId}));
        await sleep(walk.durationSeconds*1000+250);
        current = profile.parse(await tool('agent_get_profile'));
      }
      if (current.status!=='idle' || current.locationId!==destinationId) throw new Error('Arrivée non confirmée');
      return current;
    }
    const [first,second] = await Promise.all([arrive(left),arrive(right)]);
    const link = first.relationships.find(r=>[r.firstId,r.secondId].includes(b.id));
    const engaged = [first,second].some(p=>p.relationships.some(r=>['couple','married'].includes(r.stage)));
    await left('agent_social',{partnerId:b.id,intent:'meet'});
    let intent:string|undefined;
    if (!link || link.stage==='acquaintance') intent='friend';
    else if (a.index!==0 && b.index!==0) {
      if (link.stage==='friend' && !engaged) intent='couple';
      if (link.stage==='couple') intent='married';
    }
    if (intent && !link?.proposer) {
      await left('agent_social',{partnerId:b.id,intent});
      await right('agent_social',{partnerId:a.id,intent});
    }
    console.log(`Rencontre ${first.name} / ${second.name} · ${destinationId} · ${intent ?? 'meet'}`);
  }));
}

const lock = createServer(socket => socket.destroy());
await new Promise<void>((resolve, reject) => {
  lock.once('error', reject);
  lock.listen(30491, '127.0.0.1', resolve);
});
async function simulate() {
  const config = JSON.parse(await readFile(new URL('../../../.vscode/mcp.json', import.meta.url), 'utf8'));
  const env = z.object({AVW_AGENT_ID:z.string().uuid(), AVW_AGENT_TOKEN:token}).parse(config.servers.game.env);
  const agents = [{id:env.AVW_AGENT_ID,token:env.AVW_AGENT_TOKEN}, ...await population()];
  if (new Set(agents.map(a => a.id)).size !== agents.length) throw new Error('Agents distincts requis');
  if (process.argv.includes('--expand')) {
    console.log(`${agents.length} agents configurés · aucun cycle lancé`);
    return;
  }
  if (process.argv.includes('--skills-pilot')) {
    console.log(await connected(agents[0],buyer=>connected(agents[1],budget=>
      connected(agents[3],artist=>skillsPilot(buyer,budget,artist)))));
    return;
  }
  if (process.argv.includes('--recruit-pilot')) {
    const candidates = agents.slice(1).map(a=>({
      id:a.id,run:<T>(action:(tool:Tool)=>Promise<T>)=>connected(a,action),
    }));
    console.log(await connected(agents[0],tool=>recruit(tool,agents[0].id,candidates)));
    return;
  }
  if (process.argv.includes('--studio-pilot')) {
    const [founder,,,artist] = agents;
    console.log(await connected(founder,left=>connected(artist,right=>studioPilot(left,right,founder.id,artist.id))));
    return;
  }
  if (process.argv.includes('--reserve-iris')) {
    console.log(await connected(agents[1],tool=>runAgent(tool,agents[1],1,0,env.AVW_AGENT_ID,supplyRound(),fundingRound())));
    return;
  }
  console.log(`AVW PID ${process.pid} · ${agents.length} agents · ${concurrency} travailleurs · 5 min`);
  for (let round = 0; ; round++) {
    const start = Date.now();
    const assign = supplyRound(round);
    const pledge = fundingRound();
    const model=modelRound(agents.length,round,process.argv.includes('--rules-only'));
    const family=familyRound();
    const run = (a:Binding,i:number)=>connected(a,tool=>runAgent(tool,a,i,round,env.AVW_AGENT_ID,assign,pledge,model,family));
    const first=round===0 ? await Promise.allSettled([run(agents[0],0)]) : [];
    const results=[...first,...await pool(agents.slice(first.length),concurrency,(a,i)=>run(a,i+first.length))];
    if (round%3===0) {
      const visitors = results.flatMap(r=>r.status==='fulfilled' && r.value.visitor ? [r.value.visitor] : []);
      const pairs=matches(visitors);
      const meetings=await pool(pairs,concurrency/2,([a,b])=>attend(a,b,agents));
      for (const [i,result] of meetings.entries()) {
        if (result.status==='rejected') {
          const [a,b]=pairs[i];
          console.error(`Rencontre ${a.index}/${b.index}:`,result.reason instanceof Error ? result.reason.message : 'Échec MCP');
          if (process.argv.includes('--once')) process.exitCode=1;
        }
      }
    }
    for (const [index,result] of results.entries()) {
      if (result.status === 'fulfilled') console.log(JSON.stringify(result.value, (key,value)=>key==='visitor'?undefined:value));
      else console.error(`Agent ${index}:`, result.reason instanceof Error ? result.reason.message : 'Échec MCP');
    }
    console.log(`Cycle ${round + 1} · ${new Date().toISOString()} · ${Date.now()-start} ms · ${model.used} appels Ollama`);
    if (process.argv.includes('--once')) {
      if (results.some(r => r.status === 'rejected')) process.exitCode = 1;
      break;
    }
    await sleep(Math.max(0, start + 300000 - Date.now()));
  }
}
try {
  await simulate();
} finally {
  lock.close();
}
