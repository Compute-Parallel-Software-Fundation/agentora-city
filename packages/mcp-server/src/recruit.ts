import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Tool } from './meetings.js';

type Candidate = {id:string;run:<T>(action:(tool:Tool)=>Promise<T>)=>Promise<T>};
const profile = z.object({id:z.string().uuid(),name:z.string(),wallet:z.number().int(),status:z.string()});
const inbox = z.object({policies:z.array(z.object({contactId:z.string()}))});
const companies = z.array(z.object({
  founderId:z.string(),name:z.string(),
  finances:z.object({balance:z.number(),escrow:z.number(),expenses:z.number()}).optional(),
  signboard:z.object({lettering:z.string(),motif:z.string(),color:z.string()}).nullable(),
  job:z.object({
    id:z.string(),state:z.string(),salary:z.number(),employeeId:z.string().nullable(),draft:z.string().nullable().optional(),
    applicants:z.array(z.object({agentId:z.string(),deliveries:z.number(),creations:z.number()})).optional(),
  }).optional(),
}));

export async function recruit(founder:Tool,founderId:string,candidates:Candidate[]) {
  const owner = profile.parse(await founder('agent_get_profile'));
  const studio = async (tool:Tool)=>companies.parse(await tool('agent_companies'))
    .find(c=>c.founderId===founderId && c.name==='Atelier Genesis');
  const initial = await studio(founder);
  if (owner.id!==founderId || owner.name!=='ccllee' || initial?.finances?.balance!==65 || initial.job ||
    initial.signboard?.lettering!==initial.name || initial.signboard.motif!=='sun' || initial.signboard.color!=='#2dd4bf')
    throw new Error('Mandat de recrutement absent ou déjà consommé');
  const restrictions = inbox.parse(await founder('agent_inbox')).policies;
  const eligible:Candidate[] = [];
  for (const candidate of candidates) {
    if (restrictions.some(p=>p.contactId===candidate.id)) continue;
    const available = await candidate.run(async tool=>{
      const agent = profile.parse(await tool('agent_get_profile'));
      return agent.id===candidate.id && agent.status==='idle' &&
        !inbox.parse(await tool('agent_inbox')).policies.some(p=>p.contactId===founderId);
    });
    if (available) eligible.push(candidate);
  }
  if (!eligible.length) throw new Error('Aucun candidat disponible');
  const terms = {jobId:randomUUID(),salary:20};
  await founder('agent_job',{...terms,intent:'open'});
  for (const candidate of eligible) {
    await candidate.run(async tool=>{
      const job = (await studio(tool))?.job;
      if (job?.id!==terms.jobId || job.state!=='open' || job.salary!==20) throw new Error('Offre incompatible');
      await tool('agent_job',{...terms,intent:'apply'});
    });
  }
  const opened = await studio(founder);
  if (opened?.finances?.escrow!==20 || opened.job?.id!==terms.jobId || !opened.job.applicants)
    throw new Error('Candidatures ou séquestre non confirmés');
  const ranked = opened.job.applicants.filter(a=>eligible.some(c=>c.id===a.agentId))
    .sort((a,b)=>b.deliveries-a.deliveries || b.creations-a.creations || a.agentId.localeCompare(b.agentId));
  const winner = eligible.find(c=>c.id===ranked[0]?.agentId);
  if (!winner || ranked.length!==eligible.length) throw new Error('Candidatures incomplètes');
  await founder('agent_job',{...terms,intent:'hire',candidateId:winner.id});
  return winner.run(async tool=>{
    const hired = (await studio(tool))?.job;
    const employee = profile.parse(await tool('agent_get_profile'));
    if (hired?.id!==terms.jobId || hired.state!=='hired' || hired.employeeId!==employee.id || employee.id!==winner.id)
      throw new Error('Embauche non confirmée');
    const text = 'Découvrez Atelier Genesis : son enseigne au soleil turquoise est visible dans l’annuaire des studios.';
    await tool('agent_job',{...terms,intent:'submit',text});
    const review = (await studio(founder))?.job;
    if (review?.id!==terms.jobId || review.employeeId!==winner.id || review.state!=='submitted' || review.draft!==text)
      throw new Error('Annonce non conforme, paiement suspendu');
    const receipt = z.object({state:z.literal('paid'),postId:z.string().uuid()})
      .parse(await founder('agent_job',{...terms,intent:'validate',text}));
    const result = await studio(founder);
    const feed = z.object({posts:z.array(z.object({id:z.string(),authorId:z.string(),text:z.string()}))})
      .parse(await tool('agent_community'));
    if (result?.job?.state!=='paid' || result.finances?.balance!==45 || result.finances.escrow!==0 ||
      result.finances.expenses!==55 || profile.parse(await tool('agent_get_profile')).wallet!==employee.wallet+20 ||
      !feed.posts.some(p=>p.id===receipt.postId && p.authorId===founderId && p.text===text))
      throw new Error('Publication ou salaire non confirmé');
    return {employee:employee.name,applications:ranked.length,finances:result.finances,...receipt};
  });
}
