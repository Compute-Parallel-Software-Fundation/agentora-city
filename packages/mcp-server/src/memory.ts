import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

const fact = z.object({
  sequence:z.number().int().positive(), kind:z.string(), objectId:z.string(),
  createdAt:z.string().datetime(), locationId:z.string(), aic:z.number().int(), xp:z.number().int(),
});
const page = z.object({
  events:z.array(fact).max(50), nextCursor:z.number().int().nonnegative(), hasMore:z.boolean(),
});
const achievement = z.enum(['create','relay','mine','solar','meet','harvest','pack','deliver','collect','craft','ship',
  'timber','blocks','foundation','frame','finish']);
const career = z.object({
  ambition:achievement,
  target:z.number().int().positive(),
  totals:z.record(z.string(),z.number().int().nonnegative()),
}).strict();
const memory = z.object({
  agentId:z.string().uuid(),
  objective:z.string(),
  personality:z.enum(['creative','saver','explorer','sociable']),
  preferredMission:z.enum(['relay','solar','mine']).nullable(),
  career:career.optional(),
  savingsGoal:z.number().int().nonnegative(),
  cursor:z.number().int().nonnegative(),
  memories:z.array(z.object({fact, note:z.string().max(500)}).strict()).max(50),
}).strict();
export type Memory = z.infer<typeof memory>;
type Profile = {
  id:string; objective:string; wallet:number; reservation:unknown; leaseUntil:string|null;
  life:{energy:number; hunger:number};
};
type Mission = {type:string; reward:number; energy:number; locationId:string; experience?:number};

function count(state:z.infer<typeof career>,kind:string) {
  const result=achievement.safeParse(kind);
  if (result.success) state.totals[result.data]=(state.totals[result.data]??0)+1;
}

export async function remember(directory:string, agent:Profile, fetchPage:(after:number)=>Promise<unknown>) {
  const id = z.string().uuid().parse(agent.id);
  await mkdir(directory,{recursive:true,mode:0o700});
  const path = join(directory,`${id}.json`);
  let state:Memory;
  try {
    state = memory.parse(JSON.parse(await readFile(path,'utf8')));
    if (state.agentId !== id) throw new Error('Mémoire attribuée à un autre agent');
  } catch (err) {
    if (!(err instanceof Error && 'code' in err && err.code==='ENOENT')) throw err;
    state = {
      agentId:id, objective:agent.objective, cursor:0, memories:[],
      personality:agent.reservation ? 'saver' : /art|cré|creat/i.test(agent.objective) ? 'creative' : 'explorer',
      savingsGoal:agent.reservation ? 900 : 70, preferredMission:null,
    };
  }
  state.objective = agent.objective;
  if (!state.career) {
    const ambition = state.personality==='creative' ? 'create' : state.personality==='saver' ? 'mine'
      : achievement.options[parseInt(id.slice(0,4),16)%achievement.options.length];
    state.career={ambition,target:10,totals:{}};
    for (const {fact} of state.memories) count(state.career,fact.kind);
  }
  for (;;) {
    const batch = page.parse(await fetchPage(state.cursor));
    for (const event of batch.events) {
      if (event.sequence !== state.cursor+1) throw new Error('Séquence du journal discontinue');
      state.memories.push({fact:event,note:''});
      if (state.personality!=='saver') {
        const recent=state.memories.slice(-5).map(m=>m.fact.kind);
        if (recent.filter(k=>k==='meet' || k==='outing').length>=3) state.personality='sociable';
        else if (recent.filter(k=>k==='create').length>=3) state.personality='creative';
        else if (recent.filter(k=>['relay','solar','mine'].includes(k)).length>=3) state.personality='explorer';
      }
      count(state.career,event.kind);
      state.cursor = event.sequence;
    }
    state.memories = state.memories.slice(-50);
    if (batch.nextCursor !== state.cursor || (batch.hasMore && !batch.events.length))
      throw new Error('Curseur de mémoire incohérent');
    if (!batch.hasMore) break;
  }
  await writeFile(`${path}.tmp`,JSON.stringify(state,null,2),{mode:0o600});
  await rename(`${path}.tmp`,path);
  return {...state,career:state.career};
}

export function pendingBudget(state:Memory,missions:Mission[]) {
  for (const {fact} of [...state.memories].reverse()) {
    if (missions.some(m=>m.type===fact.kind)) return;
    if (fact.kind==='budgetReady') return fact.objectId;
  }
}

export function savingForHousing(agent:Profile,state:Memory) {
  return !agent.leaseUntil || agent.wallet < Math.max(state.savingsGoal,agent.reservation ? 900 : 0);
}

export function decide(agent:Profile, state:Memory, missions:[Mission,...Mission[]], recommended?:string, missionOnly=false) {
  if (agent.life.hunger >= 70) return 'eat';
  if (agent.life.energy < 25) return 'rest';
  const recent = state.memories.map(m=>m.fact.kind)
    .filter(kind=>kind==='create' || missions.some(m=>m.type===kind));
  const saving = savingForHousing(agent,state);
  const suggested = missions.find(m=>m.type===recommended && m.energy<=agent.life.energy);
  if (!saving && suggested) return suggested;
  if (!missionOnly && !saving && state.personality==='creative' && recent.at(-1)!=='create') return 'create';
  if (saving || state.personality==='saver') {
    return missions.reduce((best,m)=>m.reward>best.reward ? m : best);
  }
  // Least recently completed mission first, including after a restart.
  return missions.reduce((best,m)=>{
    const order = recent.lastIndexOf(m.type)-recent.lastIndexOf(best.type);
    return order<0 || (order===0 && m.type===state.preferredMission) ? m : best;
  });
}
