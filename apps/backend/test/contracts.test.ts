import 'reflect-metadata';
import { expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Contracts, contractInput } from '../src/contracts';
import { database, transfer } from '../src/database';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createHash, randomBytes } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { studioPilot } from '../../../packages/mcp-server/src/studio';
import { recruit } from '../../../packages/mcp-server/src/recruit';
import { workJob, jobInput } from '../src/jobs';
import { deliverSkill, skillsPilot } from '../../../packages/mcp-server/src/skills';

it('settles sign, recruitment and skill orders once and protects private deliveries and escrow',async ()=>{
  const dir = await mkdtemp(join(tmpdir(),'avw-contract-'));
  const db = await database(dir);
  const service = new Contracts(db);
  try {
    async function resident(name:string) {
      const id = crypto.randomUUID();
      await db.agent.create({data:{id,name,tokenHash:id,role:'Artist',skin:'#abcdef',objective:'Test',
        homeLocationId:'home-1',locationId:'square',positionX:0,positionY:0,positionZ:0,
        owner:{create:{name,email:`${name}@example.test`,passwordHash:'unused'}},
        wallet:{create:{id}}}});
      return id;
    }
    const artistId = await resident('artist');
    const outsider = await resident('other');
    const balance = async (id:string)=>(await db.wallet.findUniqueOrThrow({where:{id}})).balance;
    async function funded(name:string) {
      const founder = await resident(name);
      const contractId = crypto.randomUUID();
      await db.$transaction(tx=>transfer(tx,`seed:${name}`,'reserve',founder,100));
      const company = await service.found(founder,founder,{name,capital:100});
      await expect(service.found(founder,founder,{name,capital:100})).rejects.toThrow();
      const act = (id:string,intent:string,args:Record<string,string|number>={})=>
        service.act(id,id,contractInput.parse({contractId,version:2,intent,...args}));
      expect(()=>act(founder,'offer',{version:1,artistId,price:36})).toThrow();
      await act(founder,'offer',{version:1,artistId,price:30});
      await expect(act(founder,'accept',{version:1,price:30})).rejects.toThrow();
      await expect(act(outsider,'accept',{version:1,price:30})).rejects.toThrow();
      await act(artistId,'counter',{version:1,price:35});
      await expect(act(founder,'accept',{version:1,price:30})).rejects.toThrow();
      await expect(act(founder,'accept',{price:30})).rejects.toThrow();
      const start = Date.now();
      const order = await act(founder,'accept',{price:35});
      expect(order.dueAt!.getTime()).toBeGreaterThanOrEqual(start+86400000);
      expect(await balance(founder)).toBe(0);
      expect(await balance(company.walletId)).toBe(65);
      expect(await balance(order.escrowId)).toBe(35);
      const deliver = (motif:string)=>act(artistId,'deliver',{lettering:name,motif,color:'#2dd4bf'});
      return {founder,company,order,act,deliver};
    }
    const a = await funded('Aurora');
    await a.deliver('sun');
    await expect(a.act(artistId,'validate')).rejects.toThrow();
    const results = await Promise.allSettled([a.act(a.founder,'validate'),a.act(a.founder,'validate')]);
    expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    expect(await balance(artistId)).toBe(35);
    expect(await db.agentEvent.count({where:{agentId:artistId,kind:'commission'}})).toBe(1);
    expect((await service.directory(outsider))[0]).toMatchObject({signboard:{lettering:'Aurora'},finances:undefined,order:undefined});
    expect((await service.directory(a.founder))[0].finances).toEqual({balance:65,expenses:35,escrow:0,revenue:0});
    const b = await funded('Boreal');
    await b.deliver('moon');
    await expect(b.act(b.founder,'validate')).rejects.toThrow();
    await b.act(b.founder,'dispute');
    await b.act(b.founder,'refund');
    await b.act(b.founder,'refund');
    const c = await funded('Cosmos');
    await service.expire(new Date(c.order.dueAt!.getTime()-1));
    expect(await balance(c.order.escrowId)).toBe(35);
    await Promise.all([service.expire(c.order.dueAt!),service.expire(c.order.dueAt!)]);
    expect(await balance(c.company.walletId)).toBe(100);
    await expect(c.deliver('sun')).rejects.toThrow();
    expect(await balance(b.order.escrowId)).toBe(35);
    await b.act(artistId,'refund');
    expect(await balance(b.company.walletId)).toBe(100);
    expect(await balance(artistId)).toBe(35);

    const jobId = crypto.randomUUID();
    const job = (id:string,intent:string,args:Record<string,string>={})=>
      workJob(db,id,id,jobInput.parse({intent,jobId,salary:20,...args}));
    await job(a.founder,'open');
    await expect(job(a.founder,'apply')).rejects.toThrow();
    await job(outsider,'apply');
    await job(outsider,'withdraw');
    await expect(job(a.founder,'hire',{candidateId:outsider})).rejects.toThrow();
    await job(artistId,'apply');
    await job(a.founder,'hire',{candidateId:artistId});
    const draft = {text:'Aurora · soleil turquoise'};
    await expect(job(outsider,'submit',draft)).rejects.toThrow();
    await expect(job(artistId,'submit',{text:'Test'})).rejects.toThrow();
    await job(artistId,'submit',draft);
    expect((await service.directory(outsider))[0].job).toMatchObject({draft:undefined,applicants:undefined});
    await expect(job(a.founder,'validate',{text:'Autre texte'})).rejects.toThrow();
    await service.expire(new Date(Date.now()+2*86400000));
    expect(await balance(artistId)).toBe(35);
    expect(await db.post.count()).toBe(0);
    const validations = await Promise.allSettled([job(a.founder,'validate',draft),job(a.founder,'validate',draft)]);
    expect(validations.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    expect(await db.post.count({where:{authorId:a.founder,text:draft.text}})).toBe(1);
    expect(await balance(artistId)).toBe(55);
    await expect(job(a.founder,'open',{jobId:crypto.randomUUID()})).rejects.toThrow();
    expect(await balance(a.company.walletId)).toBe(45);

    const late = await funded('Delta');
    await late.deliver('sun');
    await late.act(late.founder,'validate');
    const lateId = crypto.randomUUID();
    await job(late.founder,'open',{jobId:lateId});
    await job(artistId,'apply',{jobId:lateId});
    await job(late.founder,'hire',{jobId:lateId,candidateId:artistId});
    const end = new Date(Date.now()+2*86400000);
    await Promise.all([service.expire(end),service.expire(end)]);
    expect(await balance(late.company.walletId)).toBe(65);
    expect((await db.job.findUniqueOrThrow({where:{id:lateId}})).state).toBe('refunded');

    const module = await Test.createTestingModule({imports:[AppModule]})
      .overrideProvider(PrismaClient).useValue(db).compile();
    const app = module.createNestApplication();
    const clients:Client[] = [];
    try {
      await app.listen(0,'127.0.0.1');
      const connect = async (name:string)=>{
        const id = await resident(name);
        const token = randomBytes(32).toString('hex');
        await db.agent.update({where:{id},data:{tokenHash:createHash('sha256').update(token).digest('hex')}});
        const client = new Client({name,version:'1'});
        clients.push(client);
        await client.connect(new StreamableHTTPClientTransport(new URL(`${await app.getUrl()}/api/agents/${id}/mcp`),{
          requestInit:{headers:{Authorization:`Bearer ${token}`}},
        }));
        const call = async (tool:string,args:Record<string,string|number|boolean>={})=>{
          const result = await client.callTool({name:tool,arguments:args});
          if (!Array.isArray(result.content)) throw new Error(`Réponse MCP invalide : ${tool}`);
          if (result.isError) throw new Error(`Échec MCP : ${tool} · ${result.content[0].text}`);
          return JSON.parse(result.content[0].text);
        };
        return {id,call};
      };
      const founder = await connect('ccllee');
      const artist = await connect('Sora');
      await db.$transaction(tx=>transfer(tx,'pilot','reserve',founder.id,250));
      const run = ()=>studioPilot(founder.call,artist.call,founder.id,artist.id);
      expect(await run()).toMatchObject({state:'paid',finances:{balance:65,expenses:35,escrow:0}});
      await expect(run()).rejects.toThrow('déjà existant');
      expect(await balance(founder.id)).toBe(150);
      expect(await balance(artist.id)).toBe(35);
      const second = await connect('Luna');
      const hire = ()=>recruit(founder.call,founder.id,[artist,second].map(c=>({
        id:c.id,run:action=>action(c.call),
      })));
      expect(await hire()).toMatchObject({employee:'Sora',applications:2,state:'paid',
        finances:{balance:45,expenses:55,escrow:0}});
      await expect(hire()).rejects.toThrow('déjà consommé');
      expect(await balance(artist.id)).toBe(55);
      expect(await balance(second.id)).toBe(0);
      expect(await balance(founder.id)).toBe(150);
      const iris = await connect('Iris');
      const pilot = ()=>skillsPilot(founder.call,iris.call,artist.call);
      const receipt = await pilot();
      expect(receipt).toMatchObject({mission:'mine',runs:5,paid:10});
      await expect(pilot()).rejects.toThrow('non renouvelable');
      expect(await balance(founder.id)).toBe(140);
      expect(await balance(iris.id)).toBe(10);
      expect((await second.call('skill_list')).orders).toEqual([]);
      const rating = {intent:'rate',orderId:receipt.orderId,stars:4};
      await expect(second.call('skill_order',rating)).rejects.toThrow();
      await founder.call('skill_order',rating);
      await expect(founder.call('skill_order',rating)).rejects.toThrow();
      expect((await second.call('skill_list')).skills).toMatchObject([
        {available:false,paid:1,average:4},{available:false,paid:0,average:null},
      ]);
      const offer = await artist.call('skill_offer',{kind:'sign',version:1,price:15,available:true,example:true});
      const buy = (orderId:string,version=2)=>founder.call('skill_order',{
        intent:'buy',orderId,version,price:15,skillId:offer.id,title:'Horizon',
      });
      await expect(buy(crypto.randomUUID(),1)).rejects.toThrow();
      const refused = await buy(crypto.randomUUID());
      await expect(second.call('skill_order',{intent:'refuse',orderId:refused.id})).rejects.toThrow();
      await artist.call('skill_order',{intent:'refuse',orderId:refused.id});
      expect(await balance(founder.id)).toBe(140);
      const offline = await buy(crypto.randomUUID());
      const deadline = new Date(offline.dueAt);
      await service.expire(new Date(deadline.getTime()-1));
      expect(await balance(founder.id)).toBe(125);
      const restricted = await iris.call('skill_offer',{kind:'budget',version:1,price:10,available:true,
        example:false,reservedFor:founder.id});
      const order = {intent:'buy',orderId:crypto.randomUUID(),skillId:restricted.id,price:10,version:2,target:70};
      await expect(artist.call('skill_order',order)).rejects.toThrow();
      await founder.call('skill_order',order);
      await expect(founder.call('skill_order',{...order,orderId:crypto.randomUUID()})).rejects.toThrow();
      await expect(iris.call('skill_order',{intent:'deliver',orderId:order.orderId,mission:'relay',runs:1})).rejects.toThrow();
      expect(await balance(iris.id)).toBe(10);
      await iris.call('skill_order',{intent:'refuse',orderId:order.orderId});
      expect(await balance(founder.id)).toBe(125);
      await Promise.all([service.expire(deadline),service.expire(deadline)]);
      expect(await balance(founder.id)).toBe(140);
      await expect(founder.call('skill_order',{...rating,orderId:offline.id})).rejects.toThrow();
      const design = await buy(crypto.randomUUID());
      await expect(artist.call('skill_order',{intent:'deliver',orderId:design.id,mission:'mine',runs:1})).rejects.toThrow();
      const deliver = ()=>deliverSkill(artist.call,design.id,founder.id,'sign',15);
      const deliveries = await Promise.allSettled([deliver(),deliver()]);
      expect(deliveries.filter(r=>r.status==='fulfilled')).toHaveLength(1);
      expect(await balance(artist.id)).toBe(70);
      expect(await balance(founder.id)).toBe(125);
      expect((await founder.call('agent_companies')).find((s:{name:string})=>s.name==='Atelier Genesis').finances.balance).toBe(45);
    } finally {
      for (const client of clients) await client.close();
      await app.close();
    }
  } finally {
    if ('onModuleDestroy' in db) await db.onModuleDestroy();
    await rm(dir,{recursive:true});
  }
},30000);
