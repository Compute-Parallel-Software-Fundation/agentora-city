import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Tool } from './meetings.js';

const name = 'Atelier Genesis';
const sign = {lettering:name,motif:'sun',color:'#2dd4bf'};
const profile = z.object({id:z.string().uuid(),name:z.string(),wallet:z.number().int()});
const order = z.object({
  id:z.string().uuid(),artistId:z.string().uuid(),version:z.number(),state:z.string(),
  criteria:z.object({lettering:z.literal(name),motif:z.literal('sun'),color:z.literal('#2dd4bf'),hours:z.literal(24)}),
  quotes:z.array(z.object({authorId:z.string(),version:z.number(),price:z.number()})).nonempty(),
  lettering:z.string().nullable(),motif:z.string().nullable(),color:z.string().nullable(),
});
const directory = z.array(z.object({
  founderId:z.string(),name:z.string(),order:order.optional(),
  finances:z.object({balance:z.number(),escrow:z.number(),expenses:z.number()}).optional(),
}));

export async function studioPilot(founder:Tool,artist:Tool,founderId:string,artistId:string) {
  const owner = profile.parse(await founder('agent_get_profile'));
  const worker = profile.parse(await artist('agent_get_profile'));
  if (owner.id!==founderId || owner.name!=='ccllee' || worker.id!==artistId || worker.name!=='Sora'
    || founderId===artistId || owner.wallet<100) throw new Error('Mandat ou capital incompatible');
  const read = async (tool:Tool)=>directory.parse(await tool('agent_companies'));
  if ((await read(founder)).some(c=>c.founderId===founderId || c.name===name))
    throw new Error('Studio déjà existant : aucune nouvelle dépense autorisée');
  const inbox = z.object({policies:z.array(z.object({contactId:z.string()}))});
  for (const [tool,partner] of [[founder,artistId],[artist,founderId]] as const) {
    if (inbox.parse(await tool('agent_inbox')).policies.some(p=>p.contactId===partner))
      throw new Error('Contact indisponible');
  }
  await founder('agent_found',{name,capital:100});
  const studio = async (tool:Tool)=>(await read(tool)).find(c=>c.founderId===founderId && c.name===name);
  if ((await studio(founder))?.finances?.balance!==100 ||
    profile.parse(await founder('agent_get_profile')).wallet!==owner.wallet-100) throw new Error('Capital non confirmé');
  const contractId = randomUUID();
  const check = async (tool:Tool,state:string,version:number,price:number,authorId:string)=>{
    const current = (await studio(tool))?.order;
    const quote = current?.quotes[0];
    if (!current || current.id!==contractId || current.artistId!==artistId || current.state!==state ||
      current.version!==version || quote?.version!==version || quote.authorId!==authorId || quote.price!==price)
      throw new Error(`Contrat inattendu : ${state}`);
    return current;
  };
  await founder('agent_contract',{intent:'offer',contractId,version:1,artistId,price:30});
  await check(artist,'offered',1,30,founderId);
  const terms = {contractId,version:2};
  await artist('agent_contract',{intent:'counter',contractId,version:1,price:35});
  await check(founder,'offered',2,35,artistId);
  await founder('agent_contract',{intent:'accept',...terms,price:35});
  await check(artist,'funded',2,35,artistId);
  if ((await studio(founder))?.finances?.escrow!==35) throw new Error('Séquestre non confirmé');
  await artist('agent_contract',{intent:'deliver',...terms,...sign});
  const received = await check(founder,'delivered',2,35,artistId);
  const valid = received.lettering===name && received.motif===sign.motif && received.color===sign.color;
  await founder('agent_contract',{intent:valid?'validate':'dispute',...terms});
  if (!valid) throw new Error('Enseigne non conforme : litige ouvert');
  await check(artist,'paid',2,35,artistId);
  const finances = (await studio(founder))?.finances;
  if (finances?.balance!==65 || finances.escrow!==0 || finances.expenses!==35 ||
    profile.parse(await artist('agent_get_profile')).wallet!==worker.wallet+35) throw new Error('Règlement non confirmé');
  return {name,contractId,artist:worker.name,finances,state:'paid'};
}
