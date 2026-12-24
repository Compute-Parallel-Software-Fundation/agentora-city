import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export type Tool = (name:string,args?:Record<string,string|number|boolean>)=>Promise<unknown>;
const venue = z.enum(['cafe','park','square']);
const message = z.object({
  id:z.string().uuid(),senderId:z.string().uuid(),recipientId:z.string().uuid(),
  kind:z.string(),locationId:z.string().nullable(),resolved:z.boolean(),
});
const inbox = z.object({
  messages:z.array(message),policies:z.array(z.object({contactId:z.string()})),
});
export async function available(tool:Tool,id:string,index:number,personality:string,friends:string[]=[]) {
  const {messages,policies} = inbox.parse(await tool('agent_inbox'));
  const partner = (m:z.infer<typeof message>)=>m.senderId===id ? m.recipientId : m.senderId;
  const pending = messages.filter(m=>!m.resolved && ['invite','counter'].includes(m.kind));
  return {
    id,index, friends:new Set(friends), preferred:personality==='creative' ? 'square' : personality==='saver' ? 'park' : 'cafe',
    avoid:new Set([...policies.map(p=>p.contactId),...pending.map(partner)]),
    recent:messages.filter(m=>m.kind==='accept').map(partner),
  };
}
export type Visitor = Awaited<ReturnType<typeof available>>;

export function matches(visitors:Visitor[]) {
  const waiting = [...visitors];
  const pairs:[Visitor,Visitor][] = [];
  while (waiting.length>1) {
    const a = waiting.shift()!;
    const score = (b:Visitor)=>{
      const last = Math.max(a.recent.indexOf(b.id),b.recent.indexOf(a.id));
      const familiar=a.friends?.has(b.id) && b.friends?.has(a.id);
      return (last<0 ? 100 : last) + Number(a.preferred===b.preferred) + (familiar && last!==0 ? 2 : 0);
    };
    const b = waiting.filter(p=>!a.avoid.has(p.id) && !p.avoid.has(a.id))
      .sort((left,right)=>score(right)-score(left))[0];
    if (!b) continue;
    waiting.splice(waiting.indexOf(b),1);
    pairs.push([a,b]);
  }
  return pairs;
}

export async function negotiate(a:Visitor,b:Visitor,left:Tool,right:Tool) {
  const propose = async (tool:Tool,partnerId:string,intent:string,text:string,locationId?:string,replyTo?:string)=>{
    const sent = message.parse(await tool('agent_message',{partnerId,intent,text,key:randomUUID(),
      ...(locationId && {locationId}),...(replyTo && {replyTo})}));
    const receiver = tool===left ? right : left;
    const {messages} = inbox.parse(await receiver('agent_inbox',{partnerId:sent.senderId}));
    const received = messages.find(m=>m.id===sent.id && m.kind===intent && m.recipientId===partnerId);
    if (!received) throw new Error('Invitation non confirmée');
    return received;
  };
  const invite = await propose(left,b.id,'invite','On se retrouve pour parler du quartier ?',a.preferred);
  const counter = invite.locationId!==b.preferred
    ? await propose(right,a.id,'counter','Je préfère cet endroit, ça te convient ?',b.preferred,invite.id)
    : undefined;
  const agreement = await propose(counter ? left : right,counter ? b.id : a.id,'accept',
    'D’accord, à tout de suite !',undefined,(counter ?? invite).id);
  return venue.parse(agreement.locationId);
}
