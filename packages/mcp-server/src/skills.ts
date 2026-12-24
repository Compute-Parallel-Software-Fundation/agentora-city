import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Tool } from './meetings.js';

const profile = z.object({id:z.string().uuid(),name:z.string(),wallet:z.number().int()});
const mission=z.object({type:z.enum(['relay','solar','mine']),reward:z.number().int().positive()});
const catalog = z.object({
  skills:z.array(z.object({id:z.string().uuid(),providerId:z.string(),kind:z.enum(['budget','sign']),
    price:z.number(),version:z.number(),available:z.boolean(),canBuy:z.boolean()})),
  orders:z.array(z.object({id:z.string(),skillId:z.string(),buyerId:z.string(),state:z.string(),
    target:z.number().nullable(),title:z.string().nullable(),price:z.number(),version:z.number(),
    mission:z.string().nullable(),runs:z.number().nullable(),missions:z.array(mission).nonempty().optional()})),
});
const list = async (tool:Tool)=>catalog.parse(await tool('skill_list'));
const city = z.object({missions:z.array(mission).nonempty()});

export async function deliverSkill(tool:Tool,orderId:string,buyerId:string,kind:'budget'|'sign',price:number) {
  const provider = profile.parse(await tool('agent_get_profile'));
  const {orders,skills} = await list(tool);
  const order = orders.find(o=>o.id===orderId);
  const skill = skills.find(s=>s.id===order?.skillId);
  if (!order || skill?.providerId!==provider.id || skill.kind!==kind || order.state!=='pending' ||
    order.price!==price || order.buyerId!==buyerId) throw new Error('Commande hors mandat');
  if (kind==='sign' && order.title) {
    const motif = order.title.length>16?'star':'sun';
    return tool('skill_order',{intent:'deliver',orderId,motif,color:motif==='star'?'#ffc857':'#2dd4bf'});
  }
  const target = order.target;
  if (kind!=='budget' || (target!==70 && target!==900)) throw new Error('Entrée non prise en charge');
  const missions = order.missions ?? city.parse(await tool('world_get_status')).missions;
  const plans = missions.map(({type,reward})=>{
    const runs = Math.ceil(target/reward);
    return {mission:type,runs,excess:runs*reward-target};
  });
  const [best] = plans.sort((a,b)=>a.runs-b.runs || a.excess-b.excess);
  return tool('skill_order',{intent:'deliver',orderId,mission:best.mission,runs:best.runs});
}

export async function advice(tool:Tool,orderId:string,agentId:string) {
  const order = (await list(tool)).orders.find(o=>o.id===orderId);
  if (order?.buyerId!==agentId || order.state!=='paid' || !order.target || !order.mission || !order.runs)
    throw new Error('Conseil de logement non confirmé');
  return {mission:order.mission,runs:order.runs};
}

export async function skillsPilot(buyer:Tool,budget:Tool,artist:Tool) {
  const [owner,iris,sora] = await Promise.all([buyer,budget,artist].map(async t=>profile.parse(await t('agent_get_profile'))));
  if (owner.name!=='ccllee' || iris.name!=='Iris' || sora.name!=='Sora' || owner.wallet<80)
    throw new Error('Identité ou réserve de logement incompatible');
  const previous = await list(buyer);
  if (previous.skills.some(s=>(s.providerId===iris.id && s.kind==='budget') || (s.providerId===sora.id && s.kind==='sign')))
    throw new Error('Offre déjà existante : pilote non renouvelable');
  const offer = {kind:'budget',price:10,example:false,reservedFor:owner.id};
  await artist('skill_offer',{kind:'sign',price:15,version:0,available:false,example:false});
  await budget('skill_offer',{...offer,version:0,available:true});
  const orderId = randomUUID();
  try {
    const skill = (await list(buyer)).skills.find(s=>s.providerId===iris.id && s.kind==='budget');
    if (!skill?.canBuy || skill.version!==1 || skill.price!==10) throw new Error('Prix ou mandat incompatible');
    await buyer('skill_order',{intent:'buy',orderId,skillId:skill.id,version:1,price:10,target:70});
    await deliverSkill(budget,orderId,owner.id,'budget',10);
    const result = await advice(buyer,orderId,owner.id);
    if (profile.parse(await buyer('agent_get_profile')).wallet!==owner.wallet-10 ||
      profile.parse(await budget('agent_get_profile')).wallet!==iris.wallet+10)
      throw new Error('Règlement non confirmé');
    return {orderId,...result,paid:10};
  } finally {
    const current = (await list(budget)).skills.find(s=>s.providerId===iris.id && s.kind==='budget');
    if (current?.available && current.version===1)
      await budget('skill_offer',{...offer,version:1,available:false});
  }
}
