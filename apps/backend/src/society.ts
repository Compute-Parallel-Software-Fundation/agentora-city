import { ConflictException } from '@nestjs/common';
import type { Prisma, Activity } from '@prisma/client';
import { randomInt } from 'node:crypto';
import { recordEvent } from './journal';

const hour=3600000;
const today=()=>Math.floor(Date.now()/hour);
const programs=[
  {id:'festival',title:'Fête municipale',locationId:'square'},
  {id:'reading',title:'Cercle de lecture',locationId:'library'},
  {id:'picnic',title:'Pique-nique collectif',locationId:'park'},
  {id:'music',title:'Concert surprise',locationId:'cafe'},
  {id:'dance',title:'Bal improvisé',locationId:'square'},
];

async function program(tx:Prisma.TransactionClient,day:number) {
  const where={day};
  let row=await tx.cityDay.findUnique({where});
  if (!row) {
    const index=day%7===0?0:randomInt(4)===0?randomInt(3,5):1+day%2;
    row=await tx.cityDay.upsert({where,create:{day,program:programs[index].id},update:{day}});
  }
  const event=programs.find(p=>p.id===row.program);
  if (!event) throw new ConflictException('Programme municipal inconnu');
  return event;
}

export async function agenda(tx:Prisma.TransactionClient,id?:string) {
  const day=today();
  const event=await program(tx,day);
  const prefix=`outing:${day}:`;
  const participants=await tx.activity.count({where:{socialKey:{startsWith:prefix},status:'completed'}});
  const joined=!!id && !!await tx.activity.findUnique({where:{socialKey:prefix+id},select:{id:true}});
  return {...event,day,participants,joined};
}

function generation(confirmedAt:Date|null,day:number) {
  const ageDays=confirmedAt ? Math.max(0,day-Math.floor(confirmedAt.getTime()/hour)) : null;
  if (ageDays===null) return {ageDays,stage:'pending',locationId:null};
  if (ageDays>=18) return {ageDays,stage:'adult',locationId:null};
  if (ageDays>=10) return {ageDays,stage:'apprentice',locationId:'factory'};
  if (ageDays>=3) return {ageDays,stage:'school',locationId:'school'};
  return {ageDays,stage:'early',locationId:'park'};
}

export async function dependents(tx:Prisma.TransactionClient,id:string) {
  const day=today();
  const children=await tx.dependent.findMany({where:{OR:[{proposerId:id},{partnerId:id}]},orderBy:{confirmedAt:'asc'}});
  if (!children.length) return [];
  const pending=await tx.pact.findMany({where:{id:{in:children.filter(c=>!c.confirmedAt).map(c=>c.homeId)},until:{gt:new Date()}},select:{id:true}});
  const visits=await tx.activity.findMany({where:{type:'childcare',OR:children.map(c=>({socialKey:{endsWith:`:${c.homeId}`}}))},
    select:{socialKey:true,status:true,locationId:true}});
  return children.filter(c=>c.confirmedAt || pending.some(p=>p.id===c.homeId)).map(c=>{
    const life=generation(c.confirmedAt,day);
    const completed=visits.filter(v=>v.status==='completed' && v.socialKey?.endsWith(`:${c.homeId}`));
    return {...c,...life,day,preferredId:day%2?c.proposerId:c.partnerId,
      schoolDays:completed.filter(v=>v.locationId==='school').length,
      apprenticeshipDays:completed.filter(v=>v.locationId==='factory').length,
      status:life.locationId ? visits.find(v=>v.socialKey===`childcare:${day}:${c.homeId}`)?.status??'due' : 'inactive',
    };
  });
}

export async function socialKey(tx:Prisma.TransactionClient,id:string,type:string,locationId:string,day?:number,homeId?:string) {
  if (type!=='childcare' && type!=='outing') {
    if (day!==undefined || homeId) throw new ConflictException('Activité incompatible');
    return;
  }
  if (day!==today()) throw new ConflictException('Actualiser la journée de jeu');
  if (type==='outing') {
    if (homeId || (await program(tx,day)).locationId!==locationId) throw new ConflictException('Lieu de sortie incorrect');
    return `outing:${day}:${id}`;
  }
  if (!homeId) throw new ConflictException('Foyer requis');
  const child=await tx.dependent.findFirstOrThrow({where:{homeId,confirmedAt:{not:null},OR:[{proposerId:id},{partnerId:id}]}});
  if (generation(child.confirmedAt,day).locationId!==locationId) throw new ConflictException('Accompagnement indisponible à cet endroit ou à cet âge');
  return `childcare:${day}:${homeId}`;
}

export async function settleSocial(tx:Prisma.TransactionClient,a:Activity) {
  if (!a.socialKey) return;
  await recordEvent(tx,a.agentId,{kind:a.type,source:a.socialKey,objectId:a.id,locationId:a.locationId});
}
