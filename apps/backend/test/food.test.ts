import 'reflect-metadata';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { AppModule } from '../src/app.module';
import { database, transfer } from '../src/database';
import { foodStock } from '../src/food';
import { expireMunicipalOrders } from '../src/industry';
import { products } from '../src/types';
import { challenge } from '../src/challenge';
import { activationMetrics, playerProgress } from '../src/progress';
import { fundingRound, shortages, stillNeeded, supply, supplyRound } from '../../../packages/mcp-server/src/supply';
import { concurrency, pool } from '../../../packages/mcp-server/src/workers';
import { familyRound, outing, society, stillAvailable } from '../../../packages/mcp-server/src/society';
import { deliverSkill } from '../../../packages/mcp-server/src/skills';

async function withMarket(run:(market:{
  db:PrismaClient; clients:Client[];
  resident:(name:string,locationId:string)=>Promise<{
    id:string;act:(type:string,confirmedPrice?:number)=>Promise<{isError?:unknown}>;balance:()=>Promise<number>;
  }>;
  read:(client:Client,name:string,args?:Record<string,unknown>)=>Promise<unknown>;
  finish:()=>Promise<ReturnType<typeof supply.parse>>;
})=>Promise<void>) {
  const dir=await mkdtemp(join(tmpdir(),'avw-food-'));
  const db=await database(dir);
  const module=await Test.createTestingModule({imports:[AppModule]}).overrideProvider(PrismaClient).useValue(db).compile();
  const app=module.createNestApplication();
  const clients:Client[]=[];
  try {
    await app.listen(0,'127.0.0.1');
    const url=await app.getUrl();
    async function resident(name:string,locationId:string) {
      const id=randomUUID(), token=randomUUID();
      await db.agent.create({data:{id,name,role:'Builder',skin:'#abcdef',objective:'Test',
        tokenHash:createHash('sha256').update(token).digest('hex'),
        locationId,homeLocationId:'home-1',positionX:0,positionY:0,positionZ:0,
        owner:{create:{name,email:`${name}@example.test`,passwordHash:'unused'}},wallet:{create:{id}}}});
      const client=new Client({name,version:'1'});
      clients.push(client);
      await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/api/agents/${id}/mcp`),
        {requestInit:{headers:{authorization:`Bearer ${token}`}}}));
      return {id,act:(type:string,confirmedPrice?:number)=>client.callTool({
        name:'agent_activity',arguments:{type,locationId,confirmedPrice},
      }),balance:async()=>(await db.wallet.findUniqueOrThrow({where:{id}})).balance};
    }
    async function read(client:Client,name:string,args:Record<string,unknown>={}) {
      const result=await client.callTool({name,arguments:args});
      expect(result.isError).toBeFalsy();
      const [data]=z.array(z.object({text:z.string()})).nonempty().parse(result.content);
      return JSON.parse(data.text) as unknown;
    }
    async function finish() {
      await db.activity.updateMany({where:{status:{not:'completed'}},data:{startTime:new Date(Date.now()-30000)}});
      return supply.parse(await read(clients[0],'world_get_status'));
    }
    await run({db,clients,resident,read,finish});
  } finally {
    await Promise.all(clients.map(c=>c.close()));
    await app.close();
    await rm(dir,{recursive:true});
  }
}

it('ranks positive results by UTC period and counts confirmed partners once',()=>withMarket(
  async({db,resident})=>{
    const a=await resident('Alice','square'), b=await resident('Bob','square'), c=await resident('Cam','square');
    const now=new Date('2027-02-02T12:00:00Z');
    let sequence=0;
    async function event(agentId:string,kind:string,aic=0,createdAt=now,objectId='test') {
      await db.agentEvent.create({data:{agentId,kind,aic,createdAt,objectId,source:randomUUID(),sequence:++sequence,locationId:'square'}});
    }
    await event(c.id,'salary',500,new Date('2026-12-31T23:59:59Z'));
    await event(b.id,'salary',80,new Date('2027-01-31T23:59:59Z'));
    await event(c.id,'salary',40,new Date('2027-02-01T23:59:59Z'));
    await event(a.id,'mine',15,new Date('2027-02-02T00:00:00Z'));
    await event(a.id,'mine',15);
    await event(a.id,'mine',15);
    await event(a.id,'meal',-10);
    await event(b.id,'relay',5);
    await event(c.id,'work',3);
    await event(b.id,'friend',0,now,a.id);
    await event(b.id,'couple',0,now,a.id);
    await event(c.id,'meet');
    await event(c.id,'outing');
    const day=await challenge(db,'day',now);
    expect(day.podium).toEqual([{name:'Alice',score:9},{name:'Bob',score:7},{name:'Cam',score:5}]);
    expect(day.awards.map(a=>a.winner?.score)).toEqual([undefined,35,1,3,45/66,1]);
    expect((await challenge(db,'month',now)).awards.find(a=>a.category==='economist')?.winner).toEqual({name:'Cam',score:43});
    expect((await challenge(db,'year',now)).awards.find(a=>a.category==='economist')?.winner).toEqual({name:'Bob',score:85});
    expect((await challenge(db,'day',new Date('2027-02-03T00:00:00Z'))).podium).toEqual([]);
  },
),30000);

it('requires both parents, keeps care private after separation and settles one free visit per day',()=>withMarket(
  async({db,clients,resident,read,finish})=>{
    const a=await resident('parent1','park'),b=await resident('parent2','park');
    await resident('visitor','park');
    await db.agent.updateMany({where:{id:{in:[a.id,b.id]}},data:{leaseUntil:new Date(Date.now()+600000)}});
    const pact=(i:number,intent:string,pactId?:string)=>clients[i].callTool({name:'agent_pact',
      arguments:{intent,pactId,partnerId:i?a.id:b.id}});
    expect((await pact(0,'home')).isError).toBeFalsy();
    const {id:homeId}=await db.pact.findFirstOrThrow();
    expect((await pact(0,'child',homeId)).isError).toBe(true);
    expect((await pact(1,'accept',homeId)).isError).toBeFalsy();
    expect((await pact(0,'child',homeId)).isError).toBeFalsy();
    expect((await pact(0,'welcome',homeId)).isError).toBe(true);
    const day=Math.floor(Date.now()/3600000);
    const visit=(i:number)=>clients[i].callTool({name:'agent_activity',arguments:{type:'childcare',homeId,day,locationId:'park'}});
    expect((await visit(0)).isError).toBe(true);
    expect((await pact(1,'welcome',homeId)).isError).toBeFalsy();
    expect((await pact(1,'end',homeId)).isError).toBeFalsy();
    const board=async(i:number)=>society.parse(await read(clients[i],'world_get_status'));
    const city=await board(0);
    const preferred=city.children?.[0].preferredId;
    if (!preferred) throw new Error('Parent prioritaire absent');
    const plan=familyRound()(city,preferred);
    if (!plan) throw new Error('Visite familiale non planifiée');
    expect(plan).toMatchObject({type:'childcare',locationId:'park',homeId,day});
    expect(await read(clients[2],'agent_community')).toMatchObject({children:[]});
    expect(await read(clients[2],'world_get_status')).toMatchObject({children:[]});
    expect((await visit(2)).isError).toBe(true);
    const claims=await Promise.all([visit(0),visit(1)]);
    expect(claims.filter(r=>!r.isError)).toHaveLength(1);
    await finish();
    expect(stillAvailable(await board(1),plan)).toBe(false);
    for (const i of [0,1]) {
      expect(await read(clients[i],'agent_community')).toMatchObject({children:[{homeId,status:'completed'}]});
      expect((await visit(i)).isError).toBe(true);
    }
    expect(await db.agentEvent.count({where:{kind:'childcare'}})).toBe(1);
    expect(await db.transaction.count()).toBe(0);
  }),30000);

it('routes parents by age and retains completed lessons in the private adult branch',()=>withMarket(
  async({db,clients,resident,read,finish})=>{
    const a=await resident('teacher','school'),b=await resident('mentor','factory');
    const day=Math.floor(Date.now()/3600000);
    const age=(days:number)=>new Date((day-days)*3600000);
    const homeId=randomUUID();
    await db.dependent.create({data:{homeId,proposerId:a.id,partnerId:b.id,confirmedAt:age(3)}});
    const setAge=(days:number)=>db.dependent.update({where:{homeId},data:{confirmedAt:age(days)}});
    const board=async()=>society.parse(await read(clients[0],'world_get_status'));
    const visit=(i:number)=>clients[i].callTool({name:'agent_activity',arguments:{
      type:'childcare',homeId,day,locationId:i?'factory':'school'}});
    for (const [days,locationId] of [[2,'park'],[3,'school'],[9,'school'],[10,'factory'],[17,'factory']] as const) {
      await setAge(days);
      expect(familyRound()({...await board(),timeOfDay:17},a.id)).toMatchObject({homeId,locationId});
    }
    await setAge(3);
    expect((await visit(1)).isError).toBe(true);
    expect((await visit(0)).isError).toBeFalsy();
    await finish();
    const rewind=async(days:number)=>{
      const current=`childcare:${day}:${homeId}`,past=`childcare:${day-days}:${homeId}`;
      await db.activity.update({where:{socialKey:current},data:{socialKey:past}});
      await db.agentEvent.update({where:{source:current},data:{source:past}});
    };
    await rewind(15);
    await setAge(10);
    expect((await visit(0)).isError).toBe(true);
    expect((await visit(1)).isError).toBeFalsy();
    await finish();
    await rewind(8);
    await setAge(18);
    expect((await visit(1)).isError).toBe(true);
    expect(familyRound()({...await board(),timeOfDay:17},a.id)).toBeUndefined();
    expect(await read(clients[1],'agent_community')).toMatchObject({children:[{
      homeId,ageDays:18,stage:'adult',status:'inactive',locationId:null,schoolDays:1,apprenticeshipDays:1}]});
    expect(await db.agent.count()).toBe(2);
    expect(await db.transaction.count()).toBe(0);
  }),30000);

it('shares a daily outing and changes only mood and social life on completion',()=>withMarket(
  async({db,clients,resident,read,finish})=>{
    await resident('observer','square');
    const board=async()=>z.object({agenda:z.object({day:z.number(),locationId:z.string(),participants:z.number(),joined:z.boolean()})})
      .parse(await read(clients[0],'world_get_status')).agenda;
    const {day,locationId}=await board();
    const a=await resident('artist',locationId);
    await resident('friend',locationId);
    const social=async()=>society.parse(await read(clients[1],'world_get_status'));
    const plan=outing({...await social(),timeOfDay:17},'explorer');
    if (!plan) throw new Error('Sortie non planifiée');
    expect(plan).toEqual({type:'outing',day,locationId});
    const go=(i:number,d=day)=>clients[i].callTool({name:'agent_activity',arguments:{type:'outing',day:d,locationId}});
    expect((await go(1,day-1)).isError).toBe(true);
    for(const i of [1,2]) expect((await go(i)).isError).toBeFalsy();
    await finish();
    expect(await board()).toMatchObject({participants:2,joined:false});
    expect(stillAvailable(await social(),plan)).toBe(false);
    expect((await go(1)).isError).toBe(true);
    expect(await db.agent.findUniqueOrThrow({where:{id:a.id}})).toMatchObject({
      mood:81,socialNeed:60,energy:80,hunger:35,experience:0,knowledge:40,comfort:70,
    });
    expect(await db.transaction.count()).toBe(0);
  }),30000);

it('settles 100 distinct residents and verifies their own receipts beyond the public feed',()=>withMarket(
  async({db,clients,resident,read,finish})=>{
    const people=[];
    for (let i=0;i<100;i++) people.push(await resident(`citizen${i}`,'square'));
    const actions=await pool(people,concurrency,async person=>{
      const result=await person.act('relay');
      expect(result.isError).toBeFalsy();
    });
    expect(actions.filter(r=>r.status==='rejected')).toEqual([]);
    await finish();
    const city=await read(clients[0],'world_get_status');
    expect(city).toMatchObject({municipality:{voters:100,balance:100}});
    expect(await db.agentEvent.count({where:{kind:'relay',aic:5,xp:2}})).toBe(100);
    const publicIds=z.object({contributions:z.array(z.object({agentId:z.string()}))}).parse(city)
      .contributions.map(c=>c.agentId);
    const i=people.findIndex(p=>!publicIds.includes(p.id));
    expect(i).toBeGreaterThanOrEqual(0);
    expect(await read(clients[i],'agent_events')).toMatchObject({events:[{kind:'relay',aic:5,xp:2}]});
  }),120000);

it('elects once, rejects a tied budget and pays only new deliveries from actual mission taxes',()=>withMarket(
  async({db,clients,resident,read,finish})=>{
    const mayor=await resident('elected','office');
    const farmer=await resident('farmer','farm');
    const packer=await resident('packer','station');
    const driver=await resident('driver','cafe');
    const solar=await resident('solar','park');
    for (let i=0;i<5;i++) await resident(`citizen${i}`,'square');
    await db.agent.update({where:{id:mayor.id},data:{experience:100}});
    await db.agent.update({where:{id:driver.id},data:{role:'Driver',experience:120}});
    await db.agent.updateMany({where:{id:{in:[mayor,farmer,packer,driver,solar].map(a=>a.id)}},data:{hunger:55}});
    const status=async()=>z.object({municipality:z.object({term:z.number(),mayorId:z.string(),votes:z.number(),
      voters:z.number(),proposal:z.string(),yes:z.number(),approved:z.boolean(),balance:z.number(),spent:z.number()})})
      .parse(await read(clients[0],'world_get_status')).municipality;
    const first=await Promise.all([status(),status()]);
    expect(first[0]).toEqual(first[1]);
    expect(first[0]).toMatchObject({term:1,mayorId:mayor.id,voters:10,votes:9,proposal:'delivery',yes:5,approved:false});
    const term=await db.council.findFirstOrThrow();
    expect(term.endsAt.getTime()-term.electedAt.getTime()).toBe(7*3600000);
    await db.council.update({where:{term:1},data:{electedAt:new Date(Date.now()-60000)}});
    expect((await mayor.act('mine')).isError).toBeFalsy();
    expect((await solar.act('solar')).isError).toBeFalsy();
    await finish();
    expect(await mayor.balance()).toBe(15);
    expect(await solar.balance()).toBe(9);
    for (let i=0;i<3;i++) {
      expect((await solar.act('solar')).isError).toBeFalsy();
      await finish();
    }
    const deliver=async()=>{
      for (const [person,type] of [[farmer,'harvest'],[packer,'pack'],[driver,'deliver']] as const) {
        expect((await person.act(type)).isError).toBeFalsy();
        await finish();
      }
    };
    await deliver();
    expect(await driver.balance()).toBe(0);
    expect(await status()).toMatchObject({balance:5,spent:0});
    await db.agent.updateMany({data:{hunger:60}});
    await db.agent.update({where:{id:farmer.id},data:{experience:150}});
    await db.council.update({where:{term:1},data:{endsAt:new Date(Date.now()-1000)}});
    expect(await status()).toMatchObject({term:2,mayorId:farmer.id,approved:true,yes:10,balance:5});
    await db.council.update({where:{term:2},data:{electedAt:new Date(Date.now()-60000)}});
    await deliver();
    await deliver();
    expect(await driver.balance()).toBe(5);
    expect(await status()).toMatchObject({balance:0,spent:5});
    expect(await db.agentEvent.count({where:{kind:'bonus'}})).toBe(1);
  }),60000);

it('opens funded projects only after materials and construction settle, without duplicate debits or wages',()=>withMarket(
  async({db,clients,resident,finish,read})=>{
    const people=[];
    for (let i=0;i<9;i++) people.push(await resident(`builder${i}`,'park'));
    for (const {id} of people.slice(0,4)) {
      await db.$transaction(tx=>transfer(tx,`seed:${id}`,'reserve',id,160));
      await db.agent.update({where:{id},data:{leaseUntil:new Date(Date.now()+600000)}});
    }
    const pay=(i:number,buildId:string,savingsGoal=70)=>clients[i].callTool({
      name:'agent_fund',arguments:{buildId,amount:10,savingsGoal},
    });
    const lease=()=>clients[8].callTool({name:'agent_lease',arguments:{locationId:'cedres',key:randomUUID(),days:7,total:70}});
    await db.$transaction(tx=>transfer(tx,'rent','reserve',people[8].id,70));
    expect((await lease()).isError).toBe(true);
    expect((await clients[8].callTool({name:'agent_move',arguments:{destinationId:'atelier'}})).isError).toBe(true);
    for (const [index,buildId] of ['cedres','atelier'].entries()) {
      expect((await pay(0,buildId)).isError).toBe(true);
      await resident(`threshold${index}`,'park');
      if (!index) {
        expect(await read(clients[0],'world_get_status')).toMatchObject({municipality:{proposal:'construction',approved:true}});
        await db.council.update({where:{term:1},data:{electedAt:new Date(Date.now()-60000)}});
        await db.$transaction(tx=>transfer(tx,'seed:city','reserve','municipality',35));
      }
      expect((await pay(0,buildId,81)).isError).toBe(true);
      const proposal=fundingRound()(await finish(),{wallet:await people[0].balance(),leaseUntil:'active',reservation:null},70);
      expect(proposal).toEqual({buildId,amount:10,savingsGoal:70});
      const first=await Promise.all([pay(0,buildId),pay(0,buildId)]);
      expect(first.filter(r=>!r.isError)).toHaveLength(1);
      expect((await pay(1,buildId)).isError).toBeFalsy();
      const task=(i:number,type:string,locationId:string)=>clients[i].callTool({
        name:'agent_activity',arguments:{buildId,type,locationId},
      });
      expect((await task(4,'timber','park')).isError).toBe(true);
      const last=await Promise.all([pay(2,buildId),pay(3,buildId)]);
      expect(last.filter(r=>!r.isError)).toHaveLength(1);
      expect((await task(4,'frame','park')).isError).toBe(true);
      const claims=await Promise.all([task(4,'timber','park'),task(5,'timber','park')]);
      expect(claims.filter(r=>!r.isError)).toHaveLength(1);
      const balance=async()=>(await db.wallet.findUniqueOrThrow({where:{id:`build:${buildId}`}})).balance;
      expect(await balance()).toBe(30);
      let board=await finish();
      for (const [i,type] of ['blocks','foundation','frame','finish'].entries()) {
        const locationId=i===0?'factory':`site-${buildId}`;
        const job=shortages(board).find(j=>'buildId' in j && j.buildId===buildId);
        if (!job || !('buildId' in job)) throw new Error('Étape de construction absente');
        expect(job).toMatchObject({buildId,type,locationId});
        if (i<2) {
          expect((await clients[6].callTool({name:'agent_move',arguments:{destinationId:locationId}})).isError).toBeFalsy();
          board=await finish();
        }
        expect(stillNeeded(job,board)).toBe(true);
        expect((await task(6,job.type,job.locationId)).isError).toBeFalsy();
        expect(await balance()).toBe(24-6*i);
        board=await finish();
        expect(stillNeeded(job,board)).toBe(false);
      }
      await finish();
      expect(await balance()).toBe(0);
      expect(await db.agentEvent.count({where:{objectId:buildId,aic:6}})).toBe(5);
      expect(await db.agentEvent.count({where:{objectId:buildId,aic:-10}})).toBe(3);
      expect((await pay(3,buildId)).isError).toBe(true);
      const city=z.object({municipalHomes:z.array(z.string()),foodJobs:z.array(z.object({locationId:z.string()}))})
        .parse(await read(clients[0],'world_get_status'));
      expect(city.municipalHomes).toContain('cedres');
      expect(city.foodJobs.some(j=>j.locationId==='atelier')).toBe(index===1);
      if (!index) {
        expect((await lease()).isError).toBeFalsy();
        await resident('eleven','park');
        await resident('twelve','park');
      }
    }
    expect(await people[0].balance()).toBe(140);
    expect(await read(clients[0],'world_get_status')).toMatchObject({municipality:{spent:30,balance:5}});
    expect(await db.agentEvent.count({where:{kind:'bonus',aic:5}})).toBe(6);
    const farmer=await resident('producer','farm');
    expect((await farmer.act('harvest')).isError).toBeFalsy();
    expect((await finish()).foodStock.harvested).toBe(1);
    expect((await clients[6].callTool({name:'agent_move',arguments:{destinationId:'atelier'}})).isError).toBeFalsy();
    await finish();
    expect((await clients[6].callTool({name:'agent_activity',arguments:{type:'pack',locationId:'atelier'}})).isError).toBeFalsy();
    expect((await finish()).foodStock).toMatchObject({harvested:0,packed:1});
  }),60000);

it('reserves real lots through MCP and splits only confirmed sales between the three workers',()=>withMarket(
  async({db,clients,resident,read,finish})=>{
    const farmer=await resident('farmer','gardens');
    const packer=await resident('packer','station');
    const driver=await resident('driver','cafe');
    const buyer=await resident('buyer','cafe');
    const rival=await resident('rival','cafe');
    expect((await buyer.act('meal',12)).isError).toBe(true);
    expect((await farmer.act('harvest')).isError).toBeFalsy();
    expect((await packer.act('pack')).isError).toBe(true);
    await finish();
    expect((await foodStock(db)).harvested).toBe(1);
    expect((await packer.act('pack')).isError).toBeFalsy();
    expect((await foodStock(db)).harvested).toBe(0);
    await finish();
    expect((await driver.act('deliver')).isError).toBeFalsy();
    await finish();
    expect(await foodStock(db)).toEqual({harvested:0,packed:0,supermarket:0,cafe:1});
    const wages=()=>Promise.all([farmer.balance(),packer.balance(),driver.balance()]);
    expect(await wages()).toEqual([0,0,0]);
    expect((await buyer.act('meal',12)).isError).toBe(true);
    for (const id of [buyer.id,rival.id]) await db.$transaction(tx=>transfer(tx,`seed:${id}`,'reserve',id,12));
    expect((await buyer.act('meal')).isError).toBe(true);
    expect((await buyer.act('meal',13)).isError).toBe(true);
    expect((await foodStock(db)).cafe).toBe(1);
    const orders=await Promise.all([buyer.act('meal',12),rival.act('meal',12)]);
    expect(orders.filter(o=>!o.isError)).toHaveLength(1);
    expect((await foodStock(db)).cafe).toBe(0);
    expect(await wages()).toEqual([5,4,3]);
    expect(await buyer.balance()+await rival.balance()).toBe(12);
    await finish();
    await finish();
    expect(await wages()).toEqual([5,4,3]);
    expect(await db.agent.count({where:{hunger:5,status:'idle'}})).toBe(1);
    expect(await db.agentEvent.count({where:{kind:{in:['meal','harvest','pack','deliver']}}})).toBe(4);
    expect((await db.wallet.findUniqueOrThrow({where:{id:'food-sales'}})).balance).toBe(0);

    let city=await finish();
    for (let round=0;round<3;round++) {
      const assign=supplyRound(1);
      for (const client of clients.slice(0,2)) {
        const worker=z.object({locationId:z.string(),life:z.object({energy:z.number(),hunger:z.number()})})
          .parse(await read(client,'agent_get_profile'));
        const job=assign(city,worker);
        if (!job) throw new Error('Missing shortage assignment');
        const move=await client.callTool({name:'agent_move',arguments:{destinationId:job.locationId}});
        expect(move.isError).toBeFalsy();
        expect(stillNeeded(job,await finish())).toBe(true);
        const work=await client.callTool({name:'agent_activity',arguments:{type:job.type,locationId:job.locationId}});
        expect(work.isError).toBeFalsy();
      }
      city=await finish();
    }
    expect(city.foodStock).toEqual({harvested:0,packed:0,supermarket:1,cafe:1});
    expect(await db.activity.count({where:{type:'harvest',locationId:{in:['farm','orchard']},status:'completed'}})).toBe(2);
    expect(await db.activity.count({where:{type:'pack',locationId:'factory',status:'completed'}})).toBe(1);
    expect(await wages()).toEqual([5,4,3]);
  }),60000);

it('funds each company order once, pays only on delivery and uses each lot once',()=>withMarket(
  async({db,clients,resident,finish})=>{
    const buyer=await resident('buyer','station');
    const seller=await resident('seller','station');
    for (const [i,actor] of [buyer,seller].entries()) {
      await db.$transaction(tx=>transfer(tx,`seed:${i}`,'reserve',actor.id,100));
      expect((await clients[i].callTool({name:'agent_found',arguments:{name:`Studio ${i}`,capital:100}})).isError).toBeFalsy();
    }
    const supplier=await db.company.findUniqueOrThrow({where:{founderId:seller.id}});
    const funds=async(founderId:string)=>(await db.company.findUniqueOrThrow({where:{founderId},include:{wallet:true}})).wallet.balance;
    const trade=(args:Record<string,unknown>,i=0)=>clients[i].callTool({name:'agent_supply',arguments:args});
    expect((await trade({intent:'catalog',products:products.map(p=>p.id)},1)).isError).toBeFalsy();
    let spent=0,margin=0;
    for (const item of products) {
      const orderId=randomUUID();
      const order={intent:'order',supplierId:supplier.id,product:item.id,orderId};
      expect((await trade(order)).isError).toBe(true);
      expect((await trade({...order,confirmedPrice:item.price+1})).isError).toBe(true);
      const confirmed={...order,confirmedPrice:item.price};
      expect((await trade(confirmed,1)).isError).toBe(true);
      for (let i=0;i<2;i++) expect((await trade(confirmed)).isError).toBeFalsy();
      spent+=item.price;
      expect(await funds(buyer.id)).toBe(100-spent);
      expect((await clients[0].callTool({name:'agent_activity',arguments:{orderId,type:'craft',locationId:'station'}})).isError).toBe(true);
      for (const [i,type] of ['collect','craft','ship'].entries()) {
        const worker=await resident(`${item.id}${i}`,'square');
        const client=clients.at(-1)!;
        const city=await finish();
        const assign=supplyRound();
        const profile={locationId:'square',life:{energy:80,hunger:35}};
        // The two empty shops take priority over company work.
        assign(city,profile);
        assign(city,profile);
        const job=assign(city,profile);
        if (!job || !('orderId' in job)) throw new Error('Mission commerciale absente');
        expect(job).toMatchObject({type,orderId,locationId:item.sites[i]});
        expect(assign(city,profile)).toBeUndefined();
        expect((await client.callTool({name:'agent_move',arguments:{destinationId:job.locationId}})).isError).toBeFalsy();
        expect(stillNeeded(job,await finish())).toBe(true);
        const task={orderId:job.orderId,type:job.type,locationId:job.locationId};
        expect((await client.callTool({name:'agent_activity',arguments:task})).isError).toBeFalsy();
        if (type==='craft') expect((await clients[0].callTool({name:'agent_activity',arguments:task})).isError).toBe(true);
        expect(await worker.balance()).toBe(0);
        expect(await funds(seller.id)).toBe(100+margin);
        expect(stillNeeded(job,await finish())).toBe(false);
      }
      margin+=item.price-12;
      await finish();
      expect(await funds(seller.id)).toBe(100+margin);
      expect((await challenge(db,'year')).awards.find(a=>a.category==='entrepreneur')?.winner)
        .toEqual({name:'seller',company:'Studio 1',score:margin});
      const workers=await db.activity.findMany({where:{supplyId:orderId},include:{agent:{include:{wallet:true}}}});
      expect(workers.map(w=>w.agent.wallet?.balance).sort()).toEqual([3,4,5]);
      const guest=await resident(`guest${item.id}`,item.use==='sleep'?'home-1':item.sites[2]);
      await db.agent.update({where:{id:guest.id},data:{leaseUntil:new Date(Date.now()+60000),comfort:20}});
      for (let i=0;i<2;i++) {
        expect((await guest.act(item.use)).isError).toBeFalsy();
        await finish();
      }
      const stats=await db.agent.findUniqueOrThrow({where:{id:guest.id}});
      expect(item.use==='class'?stats.knowledge:stats.comfort).toBe(item.use==='class'?75:item.use==='care'?65:25);
    }
    expect(await db.supplyOrder.count({where:{used:true}})).toBe(3);
    expect(await playerProgress(db,seller.id)).toMatchObject({playerSale:true,publicDelivery:false});
  }),60000);

it('caps public demand by city, product and company without charging acceptance twice',()=>withMarket(
  async({db,clients,resident,read})=>{
    const founders=[];
    for (let i=0;i<4;i++) {
      const founder=await resident(`public${i}`,'square');
      founders.push(founder);
      await db.$transaction(tx=>transfer(tx,`capital:${i}`,'reserve',founder.id,100));
      expect((await clients[i].callTool({name:'agent_found',arguments:{name:`Public ${i}`,capital:100}})).isError).toBeFalsy();
      expect((await clients[i].callTool({name:'agent_supply',arguments:{intent:'catalog',products:products.map(p=>p.id)}})).isError).toBeFalsy();
    }
    const reserve=async()=>(await db.wallet.findUniqueOrThrow({where:{id:'reserve'}})).balance;
    const before=await reserve();
    const accept=(i:number,product=products[0],orderId=randomUUID(),price=product.price)=>
      clients[i].callTool({name:'agent_supply',arguments:{intent:'municipal',product:product.id,orderId,confirmedPrice:price}});
    expect((await accept(0,products[0],randomUUID(),products[0].price+1)).isError).toBe(true);
    expect(await reserve()).toBe(before);
    await db.wallet.create({data:{id:'reserve-test-sink'}});
    await db.$transaction(tx=>transfer(tx,'reserve-test-drain','reserve','reserve-test-sink',before));
    expect((await accept(0)).isError).toBe(true);
    expect(await db.supplyOrder.count()).toBe(0);
    expect(await db.wallet.count({where:{id:{startsWith:'supply:'}}})).toBe(0);
    await db.$transaction(tx=>transfer(tx,'reserve-test-restore','reserve-test-sink','reserve',before));
    const claims=await Promise.all([accept(0),accept(1)]);
    expect(claims.filter(c=>!c.isError)).toHaveLength(1);
    const first=await db.supplyOrder.findFirstOrThrow({include:{supplier:true}});
    const winner=founders.findIndex(f=>f.id===first.supplier.founderId);
    expect((await accept(winner,products[0],first.id)).isError).toBeFalsy();
    expect((await accept(winner,products[1])).isError).toBe(true);
    const remaining=[0,1,2,3].filter(i=>i!==winner);
    for (let n=1;n<products.length;n++) expect((await accept(remaining[n-1],products[n])).isError).toBeFalsy();
    expect((await accept(remaining[2])).isError).toBe(true);
    expect(await db.supplyOrder.count()).toBe(3);
    expect(await reserve()).toBe(before-54);
    expect(await read(clients[winner],'world_get_status')).toMatchObject({
      industry:{municipal:{accepted:3,committed:54,myAccepted:true,offers:expect.arrayContaining([{product:products[0].id,price:products[0].price,available:false}])}},
    });
    expect((await db.wallet.findMany({where:{id:{in:(await db.company.findMany()).map(c=>c.walletId)}}})).map(w=>w.balance)).toEqual([100,100,100,100]);
  }),60000);

it('pays public production only on delivery and does not count it as a player sale',()=>withMarket(
  async({db,clients,resident,finish})=>{
    const founder=await resident('publicFounder','square');
    const worker=await resident('publicWorker','square');
    await db.$transaction(tx=>transfer(tx,'founder-capital','reserve',founder.id,100));
    expect((await clients[0].callTool({name:'agent_found',arguments:{name:'Public supplier',capital:100}})).isError).toBeFalsy();
    const product=products[0];
    expect((await clients[0].callTool({name:'agent_supply',arguments:{intent:'catalog',products:[product.id]}})).isError).toBeFalsy();
    const orderId=randomUUID();
    expect((await clients[0].callTool({name:'agent_supply',arguments:{
      intent:'municipal',orderId,product:product.id,confirmedPrice:product.price,
    }})).isError).toBeFalsy();
    const company=await db.company.findUniqueOrThrow({where:{founderId:founder.id}});
    for (const [i,type] of ['collect','craft','ship'].entries()) {
      expect(await worker.balance()).toBe(0);
      expect((await db.wallet.findUniqueOrThrow({where:{id:company.walletId}})).balance).toBe(100);
      expect((await clients[1].callTool({name:'agent_move',arguments:{destinationId:product.sites[i]}})).isError).toBeFalsy();
      await finish();
      expect((await clients[1].callTool({name:'agent_activity',arguments:{type,orderId,locationId:product.sites[i]}})).isError).toBeFalsy();
      if (type==='ship') {
        await db.activity.updateMany({where:{supplyId:orderId,status:'working'},data:{startTime:new Date(Date.now()-30000)}});
        await db.supplyOrder.update({where:{id:orderId},data:{expiresAt:new Date(Date.now()-1000)}});
        await expireMunicipalOrders(db,new Date());
        expect((await db.supplyOrder.findUniqueOrThrow({where:{id:orderId}})).expiredAt).toBeNull();
      }
      await finish();
    }
    await finish();
    expect(await worker.balance()).toBe(12);
    expect((await db.wallet.findUniqueOrThrow({where:{id:company.walletId}})).balance).toBe(103);
    expect((await db.wallet.findUniqueOrThrow({where:{id:`supply:${orderId}`}})).balance).toBe(0);
    expect(await playerProgress(db,founder.id)).toMatchObject({mcpConnected:true,publicDelivery:true,playerSale:false,company:true});
    expect(await playerProgress(db,worker.id)).toMatchObject({earned:true,publicDelivery:false,playerSale:false,experience:9});
    expect(await activationMetrics(db)).toMatchObject({publicOrders:1,playerSales:0});
  }),60000);

it('refunds expired public escrow once and keeps the daily quota consumed',()=>withMarket(
  async({db,clients,resident,finish,read})=>{
    const founder=await resident('expiredFounder','square');
    await db.$transaction(tx=>transfer(tx,'expiry-capital','reserve',founder.id,100));
    expect((await clients[0].callTool({name:'agent_found',arguments:{name:'Expiring supplier',capital:100}})).isError).toBeFalsy();
    const product=products[0];
    expect((await clients[0].callTool({name:'agent_supply',arguments:{intent:'catalog',products:[product.id]}})).isError).toBeFalsy();
    const before=(await db.wallet.findUniqueOrThrow({where:{id:'reserve'}})).balance;
    const orderId=randomUUID();
    const accept=(id:string)=>clients[0].callTool({name:'agent_supply',arguments:{
      intent:'municipal',orderId:id,product:product.id,confirmedPrice:product.price,
    }});
    expect((await accept(orderId)).isError).toBeFalsy();
    await db.supplyOrder.update({where:{id:orderId},data:{expiresAt:new Date(Date.now()+1000)}});
    await db.agent.update({where:{id:founder.id},data:{locationId:product.sites[0]}});
    expect((await clients[0].callTool({name:'agent_activity',arguments:{type:'collect',orderId,locationId:product.sites[0]}})).isError).toBe(true);
    await db.supplyOrder.update({where:{id:orderId},data:{expiresAt:new Date(Date.now()-1000)}});
    await finish();
    await finish();
    expect((await db.wallet.findUniqueOrThrow({where:{id:'reserve'}})).balance).toBe(before);
    expect((await db.wallet.findUniqueOrThrow({where:{id:`supply:${orderId}`}})).balance).toBe(0);
    expect((await db.supplyOrder.findUniqueOrThrow({where:{id:orderId}})).expiredAt).not.toBeNull();
    expect((await accept(randomUUID())).isError).toBe(true);
    const board=z.object({industry:z.object({orders:z.array(z.object({expiredAt:z.string(),job:z.unknown().optional()})),
      municipal:z.object({accepted:z.number(),committed:z.number(),myAccepted:z.boolean()})})}).parse(await read(clients[0],'world_get_status'));
    expect(board.industry.orders[0].job).toBeUndefined();
    expect(board.industry.municipal).toMatchObject({accepted:1,committed:15,myAccepted:true});
    expect(await playerProgress(db,founder.id)).toMatchObject({publicDelivery:false,playerSale:false});
  }),60000);

it('preserves legacy active rewards and budget contracts while issuing current terms',()=>withMarket(
  async({db,clients,resident,finish,read})=>{
    const buyer=await resident('legacyBuyer','square');
    const provider=await resident('legacyAdvisor','square');
    const now=Date.now();
    await db.agent.update({where:{id:buyer.id},data:{status:'working'}});
    const legacy=await db.activity.create({data:{id:randomUUID(),agentId:buyer.id,type:'relay',locationId:'square',status:'working',
      startTime:new Date(now-30000),durationSeconds:8}});
    expect(legacy.economyVersion).toBe(1);
    await finish();
    expect(await buyer.balance()).toBe(34);
    expect((await db.agent.findUniqueOrThrow({where:{id:buyer.id}})).experience).toBe(0);
    expect((await buyer.act('relay')).isError).toBeFalsy();
    await finish();
    expect(await buyer.balance()).toBe(39);
    expect((await db.agent.findUniqueOrThrow({where:{id:buyer.id}})).experience).toBe(2);
    expect((await clients[1].callTool({name:'skill_offer',arguments:{kind:'budget',price:10,version:0,available:true,example:false}})).isError).toBeFalsy();
    const skill=await db.skill.findFirstOrThrow({where:{providerId:provider.id}});
    const ids=[randomUUID(),randomUUID()];
    for (const [i,orderId] of ids.entries()) {
      expect((await clients[0].callTool({name:'skill_order',arguments:{
        intent:'buy',orderId,skillId:skill.id,price:10,version:1,target:70,
      }})).isError).toBeFalsy();
      expect((await db.skillOrder.findUniqueOrThrow({where:{id:orderId}})).economyVersion).toBe(2);
      if (!i) await db.skillOrder.update({where:{id:orderId},data:{economyVersion:1}});
      const delivery=(runs:number)=>clients[1].callTool({name:'skill_order',arguments:{intent:'deliver',orderId,mission:'mine',runs}});
      if (i) {
        expect((await delivery(1)).isError).toBe(true);
        expect((await delivery(5)).isError).toBeFalsy();
      } else {
        await deliverSkill((name,args)=>read(clients[1],name,args),orderId,buyer.id,'budget',10);
      }
    }
    const market=z.object({orders:z.array(z.object({id:z.string(),missions:z.array(z.object({type:z.string(),reward:z.number()}))}))})
      .parse(await read(clients[0],'skill_list'));
    expect(market.orders.find(o=>o.id===ids[0])?.missions.find(m=>m.type==='mine')?.reward).toBe(81);
    expect(market.orders.find(o=>o.id===ids[1])?.missions.find(m=>m.type==='mine')?.reward).toBe(15);
  }),60000);
