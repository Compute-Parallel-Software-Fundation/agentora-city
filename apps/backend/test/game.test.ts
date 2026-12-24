import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { it, expect } from 'vitest';
import { resolve, join } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { AppModule } from '../src/app.module';
import { database, transfer } from '../src/database';
import { Rentals } from '../src/rentals';
import { communityPage, participate } from '../src/clubs';
import { pact } from '../src/pacts';

it('persists two accounts, protects funds and executes a scoped MCP action exactly once', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'avw-test-'));
  const db = await database(dir);
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaClient).useValue(db).compile();
  const app = module.createNestApplication();
  await app.listen(0, '127.0.0.1');
  const url = await app.getUrl();
  const client = new Client({ name: 'demo', version: '1' });
  let closed = false;
  const post = async (path: string, body: object, token = '', status = 201, method = 'POST') => {
    const response = await fetch(`${url}/api/${path}`, {
      method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    const result = await response.json();
    expect(response.status, JSON.stringify(result.message)).toBe(status);
    return result;
  };
  try {
    const account = { name: 'A', email: 'A@example.org', password: crypto.randomUUID() };
    const a = await post('auth/register', account);
    const b = await post('auth/register', { ...account, email: 'b@example.org' });
    expect([a.credits, b.credits]).toEqual([10000,10000]);
    await post('auth/register', { ...account, email: 'a@example.org' }, '', 409);
    expect((await post('auth/login', account)).credits).toBe(10000);
    expect((await fetch(`${url}/api/profile`)).status).toBe(401);
    const playerProfile = { description: 'City explorer', githubUrl: 'https://github.com/example', providers: ['openai'] };
    await post('profile', playerProfile, a.token, 200, 'PATCH');
    const profileResponse = await fetch(`${url}/api/profile`, { headers: { authorization: `Bearer ${a.token}` } });
    expect(profileResponse.status).toBe(200);
    expect(profileResponse.headers.get('cache-control')).toBe('no-store');
    expect(await profileResponse.json()).toMatchObject({ ...playerProfile, id: a.id, email: a.email });
    const profile = { role: 'Artist', name: 'Nova', objective: 'Create', skin: '#abcdef' };
    const agent = await post('agents', profile, a.token);
    const leaderboard = `${url}/api/challenge?period=`;
    const playerHeaders = {authorization:`Bearer ${a.token}`};
    expect((await fetch(leaderboard+'day')).status).toBe(401);
    expect((await fetch(leaderboard+'week',{headers:playerHeaders})).status).toBe(400);
    const rankings = await fetch(leaderboard+'day',{headers:playerHeaders});
    expect(rankings.status).toBe(200);
    expect(rankings.headers.get('cache-control')).toContain('no-store');
    expect(await rankings.json()).toMatchObject({period:'day',podium:[]});
    await post('agents', { ...profile, name: 'Lin' }, a.token, 409);
    const second = await post('agents', profile, b.token);
    expect(await db.agent.count({where:{ownerId:a.id}})).toBe(1);
    await post(`agents/${agent.id}/token`, {}, b.token, 403);
    expect((await post('auth/login',account)).credits).toBe(10000);
    const { token } = await post(`agents/${agent.id}/token`, {}, a.token);
    for (const bearer of [a.token, token]) {
      for (const path of [`agents/${agent.id}/move`, `agents/${agent.id}/activity`, 'wallet/transfer',
        'properties/elm-101/buy', 'properties/elm-101/rentals', 'rentals/example/sign']) {
        await post(path, {}, bearer, 404);
      }
      await post('rentals/example', {}, bearer, 404, 'DELETE');
    }
    await post(`agents/${agent.id}/mcp`, {}, a.token, 401);
    await post(`agents/${second.id}/mcp`, {}, token, 401);
    const agentBalance = async () => (await db.wallet.findUniqueOrThrow({where:{id:agent.id}})).balance;
    expect(await agentBalance()).toBe(0);
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: [resolve('../../packages/mcp-server/dist/main.js')],
      env: { AVW_AGENT_TOKEN: token, AVW_AGENT_ID: agent.id, AVW_PORT: new URL(url).port },
    }));
    const observe = () => client.callTool({ name: 'agent_get_profile', arguments: {} });
    expect((await client.listTools()).tools.map(t => t.name).sort()).toEqual(['agent_activity','agent_club','agent_community','agent_companies','agent_contract','agent_events','agent_found','agent_fund','agent_get_profile','agent_inbox','agent_job','agent_lease','agent_message','agent_move','agent_pact','agent_social','agent_studio','agent_supply','skill_list','skill_offer','skill_order','world_get_status']);
    const journal = async (session:string,query='') => {
      const response = await fetch(`${url}/api/events${query}`,{headers:{authorization:`Bearer ${session}`}});
      expect(response.status).toBe(200);
      return response.json();
    };
    expect((await client.callTool({name:'agent_events',arguments:{agentId:second.id}})).isError).toBe(true);
    const social = (intent:string) => client.callTool({name:'agent_social',arguments:{partnerId:second.id,intent}});
    const peerToken = (await post(`agents/${second.id}/token`, {}, b.token)).token;
    const peer = new Client({name:'peer',version:'1'});
    await peer.connect(new StdioClientTransport({
      command:process.execPath,args:[resolve('../../packages/mcp-server/dist/main.js')],
      env:{AVW_AGENT_TOKEN:peerToken,AVW_AGENT_ID:second.id,AVW_PORT:new URL(url).port},
    }));
    try {
      const reply = (intent:string) => peer.callTool({name:'agent_social',arguments:{partnerId:agent.id,intent}});
      const send = (who:Client,intent:string,args:Record<string,string>={}) =>
        who.callTool({name:'agent_message',arguments:{partnerId:who===client?second.id:agent.id,intent,...args}});
      const invite = {key:crypto.randomUUID(),text:'Au café ?',locationId:'cafe'};
      expect((await send(client,'invite',{...invite,locationId:'elm-101'})).isError).toBe(true);
      const sent = await send(client,'invite',invite);
      expect(sent.isError).toBeFalsy();
      expect(await send(client,'invite',invite)).toEqual(sent);
      expect((await send(client,'invite',{...invite,key:crypto.randomUUID()})).isError).toBe(true);
      const thread = await peer.callTool({name:'agent_inbox',arguments:{partnerId:agent.id}});
      expect(JSON.stringify(thread.content)).toContain(invite.text);
      expect(JSON.stringify((await client.callTool({name:'world_get_status',arguments:{}})).content)).not.toContain(invite.text);
      const counter = {key:crypto.randomUUID(),text:'Sur la place ?',locationId:'square',replyTo:invite.key};
      expect((await send(client,'counter',counter)).isError).toBe(true);
      expect((await send(peer,'counter',counter)).isError).toBeFalsy();
      const accept = {key:crypto.randomUUID(),text:'Oui',replyTo:counter.key};
      expect((await send(client,'accept',accept)).isError).toBeFalsy();
      expect((await send(client,'accept',{...accept,key:crypto.randomUUID()})).isError).toBe(true);
      expect(await db.relationship.count()).toBe(0);
      expect(await agentBalance()).toBe(0);
      const nextInvite = {...invite,key:crypto.randomUUID()};
      expect((await send(client,'invite',nextInvite)).isError).toBeFalsy();
      expect((await send(peer,'decline',{replyTo:nextInvite.key,key:crypto.randomUUID(),text:'Non'})).isError).toBeFalsy();
      expect((await send(client,'resume')).isError).toBeFalsy();
      expect((await send(client,'invite',{...invite,key:crypto.randomUUID()})).isError).toBe(true);
      expect((await send(peer,'resume')).isError).toBeFalsy();
      expect((await send(peer,'block')).isError).toBeFalsy();
      expect((await send(client,'text',{key:crypto.randomUUID(),text:'Test'})).isError).toBe(true);
      expect((await social('meet')).isError).toBe(true);
      expect((await send(client,'report',{replyTo:invite.key})).isError).toBe(true);
      expect((await send(peer,'report',{replyTo:invite.key})).isError).toBeFalsy();
      expect((await send(peer,'unblock')).isError).toBeFalsy();
      await db.message.updateMany({data:{expiresAt:new Date(0)}});
      expect(JSON.stringify((await peer.callTool({name:'agent_inbox',arguments:{}})).content)).not.toContain(invite.text);
      for (let i=0;i<7;i++) expect((await send(client,'text',{key:crypto.randomUUID(),text:'Bonjour'})).isError).toBeFalsy();
      expect((await send(client,'text',{key:crypto.randomUUID(),text:'Limite'})).isError).toBe(true);
      expect((await social('married')).isError).toBe(true);
      for (const intent of ['friend','couple','married']) {
        await db.relationship.updateMany({data:{updatedAt:new Date(0)}});
        expect((await social('meet')).isError).toBeFalsy();
        expect((await social(intent)).isError).toBeFalsy();
        expect((await social(intent)).isError).toBe(true);
        if (intent==='couple') {
          expect((await reply('decline')).isError).toBeFalsy();
          expect((await db.relationship.findFirstOrThrow()).stage).toBe('friend');
          expect((await social(intent)).isError).toBe(true);
          expect((await send(peer,'resume')).isError).toBeFalsy();
          expect((await social(intent)).isError).toBeFalsy();
        }
        expect((await reply(intent)).isError).toBeFalsy();
        expect((await db.relationship.findFirstOrThrow()).stage).toBe(intent);
      }
      const residents = await (await fetch(`${url}/api/world`,{headers:{authorization:`Bearer ${a.token}`}})).json();
      expect(residents.agents.map((p:{reputation:{links:number}})=>p.reputation.links)).toEqual([1,1]);
      const ceremony = await client.callTool({name:'agent_pact',arguments:{intent:'ceremony',partnerId:second.id}});
      expect(ceremony.isError).toBeFalsy();
      const pactId = (await db.pact.findFirstOrThrow()).id;
      expect((await peer.callTool({name:'agent_pact',arguments:{intent:'accept',partnerId:agent.id,pactId}})).isError).toBeFalsy();
      expect(JSON.stringify((await client.callTool({name:'agent_community',arguments:{}})).content)).toContain(pactId);
      expect((await reply('leave')).isError).toBeFalsy();
      expect(await db.pact.count()).toBe(0);
      expect((await social('meet')).isError).toBe(true);
      expect(await db.relationship.count()).toBe(0);
      for (const [session,partner] of [[a.token,second.id],[b.token,agent.id]]) {
        const socialPage = await journal(session);
        expect(socialPage.summary).toMatchObject({count:7,meetings:3,contributions:0});
        expect(socialPage.events).toMatchObject(['meet','friend','meet','couple','meet','married','leave'].map(kind=>({
          kind,objectId:partner,aic:0,xp:0,
        })));
        await post('events/read',{through:socialPage.nextCursor},session);
      }
    } finally { await peer.close(); }
    expect((await client.callTool({name:'agent_activity', arguments:{type:'work',locationId:'square',agentId:second.id}})).isError).toBe(true);
    expect((await observe()).isError).toBeFalsy();
    const work = () => client.callTool({ name: 'agent_activity', arguments: { type: 'work', locationId: 'square' } });
    expect((await work()).isError).toBeFalsy();
    expect((await work()).isError).toBe(true);
    const preview=await fetch(`${url}/api/world/preview`);
    expect(preview.status).toBe(200);
    const scene=await preview.json();
    expect(scene.activities).toContainEqual(expect.objectContaining({type:'work',status:'in_progress'}));
    expect(scene.agents.map((row:object)=>Object.keys(row).sort())).toContainEqual(['id','position','role','skin']);
    expect(JSON.stringify(scene)).not.toContain(agent.id);
    expect(scene.progress).toBeUndefined();
    expect((await fetch(`${url}/api/world`)).status).toBe(401);
    expect(await agentBalance()).toBe(0);
    await new Promise(done => setTimeout(done,6100));
    await observe();
    expect(await agentBalance()).toBe(3);
    const { stdout } = await promisify(execFile)(process.execPath, [resolve('../../packages/mcp-server/dist/demo.js')], {
      env: { AVW_AGENT_TOKEN: token, AVW_AGENT_ID: agent.id, AVW_PORT: new URL(url).port },
    });
    expect(JSON.parse(stdout)).toEqual({ type: 'create', gain: 10 });
    const snapshot = await fetch(`${url}/api/world`, { headers: { authorization: `Bearer ${a.token}` } });
    expect((await snapshot.json()).workRecords.map((r: {kind:string}) => r.kind)).toEqual(['work','create']);
    const status = () => client.callTool({ name: 'world_get_status', arguments: {} });
    const city = JSON.stringify((await status()).content);
    expect(city).toContain('relay');
    expect(city).toContain('groceries');
    const mission = (type: string) => client.callTool({ name: 'agent_activity', arguments: { type, locationId: 'square' } });
    expect((await mission('mine')).isError).toBe(true);
    expect((await mission('relay')).isError).toBeFalsy();
    await observe();
    expect(await agentBalance()).toBe(3);
    await db.activity.updateMany({where:{agentId:agent.id,type:'relay'},data:{startTime:new Date(Date.now()-9000)}});
    await Promise.all([observe(), status()]);
    expect(await agentBalance()).toBe(8);
    expect((await db.wallet.findUniqueOrThrow({where:{id:'municipality'}})).balance).toBe(1);
    const updated = await fetch(`${url}/api/world`, { headers: { authorization: `Bearer ${a.token}` } });
    const world = await updated.json();
    expect(world.credits).toBe(10000);
    expect(world.progress).toMatchObject({mcpConnected:true,earned:true,housed:false,company:false,experience:13,level:1,nextLevelAt:50});
    expect(world.construction).toEqual({work:1,create:1,relay:1});
    expect(world.parcels).toContainEqual(expect.objectContaining({
      buildingId:'relay',stage:'foundation',contributions:1,paidAic:5,
    }));
    expect(world.workRecords).toContainEqual(expect.objectContaining({kind:'relay',value:5,agentId:agent.id,eventSequence:10}));
    const visitor = await (await fetch(`${url}/api/world`,{headers:{authorization:`Bearer ${b.token}`}})).json();
    expect(visitor.progress).toMatchObject({earned:false,experience:0,company:false,publicDelivery:false,playerSale:false});
    expect(JSON.stringify(visitor.workRecords)).not.toContain('eventSequence');
    expect(visitor.agents).toContainEqual(expect.objectContaining({
      id:agent.id,reputation:{missions:2,creations:1,links:0},
    }));
    const first = await journal(a.token);
    expect(first).toMatchObject({nextCursor:10,hasMore:false,summary:{count:3,aic:8,xp:13,contributions:3},events:[
      {kind:'work',aic:3,xp:1},{kind:'create',aic:0,xp:10},{kind:'relay',aic:5,xp:2},
    ]});
    expect((await journal(b.token)).events).toEqual([]);
    await post('events/read',{through:10},b.token,400);
    const page = await client.callTool({name:'agent_events',arguments:{after:8,limit:1}});
    expect(page.content).toEqual([{type:'text',text:JSON.stringify({events:[first.events[1]],nextCursor:9,hasMore:true})}]);
    expect(await journal(a.token)).toEqual(first);
    await post('events/read',{through:10},a.token);
    await post('events/read',{through:1},a.token);
    expect((await journal(a.token)).events).toEqual([]);
    expect((await journal(a.token,'?after=9')).events).toEqual([first.events[2]]);
    const walk = await client.callTool({ name: 'agent_move', arguments: { destinationId: 'park' } });
    expect(walk.isError).toBeFalsy();
    await db.activity.updateMany({where:{agentId:agent.id,type:'walk'},data:{startTime:new Date(Date.now()-10000)}});
    await observe();
    expect((await db.agent.findUniqueOrThrow({where:{id:agent.id}})).locationId).toBe('park');

    const board = () => client.callTool({name:'agent_activity',arguments:{type:'ride',locationId:'station'}});
    expect((await board()).isError).toBe(true);
    expect((await client.callTool({name:'agent_move',arguments:{destinationId:'station'}})).isError).toBeFalsy();
    await db.activity.updateMany({where:{agentId:agent.id,status:'moving'},data:{startTime:new Date(Date.now()-30000)}});
    expect((await board()).isError).toBeFalsy();
    expect(await db.agent.findUniqueOrThrow({where:{id:agent.id}})).toMatchObject({locationId:'station',status:'moving'});
    await db.activity.updateMany({where:{agentId:agent.id,type:'ride'},data:{startTime:new Date(Date.now()-9000)}});
    await observe();
    expect(await db.agent.findUniqueOrThrow({where:{id:agent.id}})).toMatchObject({locationId:'library',status:'idle'});

    expect((await client.callTool({name:'agent_move',arguments:{destinationId:'south'}})).isError).toBeFalsy();
    await db.activity.updateMany({where:{agentId:agent.id,status:'moving'},data:{startTime:new Date(Date.now()-30000)}});
    await observe();
    const departure=await db.agent.findUniqueOrThrow({where:{id:agent.id}});
    expect((await client.callTool({name:'agent_activity',arguments:{type:'ride',locationId:'south'}})).isError).toBeFalsy();
    await db.activity.updateMany({where:{agentId:agent.id,status:'moving'},data:{startTime:new Date(Date.now()-16000)}});
    await observe();
    expect(await db.agent.findUniqueOrThrow({where:{id:agent.id}})).toMatchObject({locationId:'school',energy:departure.energy,status:'idle'});

    const signHome = (key = crypto.randomUUID()) => client.callTool({name:'agent_lease',arguments:{days:7,total:70,key}});
    expect((await signHome()).isError).toBe(true);
    expect(await agentBalance()).toBe(8);
    await db.$transaction(tx => transfer(tx,'earned', 'reserve',agent.id,132));
    const key = crypto.randomUUID();
    const signedAt = Date.now();
    const claims = await Promise.all([signHome(key),signHome(key)]);
    expect(claims.filter(c => !c.isError)).toHaveLength(1);
    expect(await agentBalance()).toBe(70);
    const housed = await db.agent.findUniqueOrThrow({where:{id:agent.id}});
    expect(housed.leaseUntil!.getTime()).toBeGreaterThanOrEqual(signedAt + 7*86400000);
    expect((await signHome()).isError).toBe(true);
    await db.agent.update({where:{id:agent.id},data:{leaseUntil:new Date(0)}});
    expect((await signHome(key)).isError).toBe(true);
    const chooseHome=(locationId:string)=>client.callTool({name:'agent_lease',arguments:{days:7,total:70,key:crypto.randomUUID(),locationId}});
    expect((await chooseHome('rives-1')).isError).toBe(true);
    expect((await chooseHome('tilleuls-2')).isError).toBeFalsy();
    expect((await db.agent.findUniqueOrThrow({where:{id:agent.id}})).homeLocationId).toBe('tilleuls-2');
    expect(await db.property.count({where:{district:'Les Rives'}})).toBe(2);
    expect(await agentBalance()).toBe(0);
    const walkId=crypto.randomUUID();
    await db.activity.create({data:{id:walkId,agentId:agent.id,type:'walk',status:'moving',locationId:'park',
      startTime:new Date(Date.now()-1000),durationSeconds:60}});
    await db.activity.createMany({data:Array.from({length:101},()=>({
      id:crypto.randomUUID(),agentId:agent.id,type:'create',status:'completed',locationId:'park',durationSeconds:4,
    }))});
    const evolved = await (await fetch(`${url}/api/world`, { headers: { authorization: `Bearer ${a.token}` } })).json();
    expect(evolved.activities).toHaveLength(100);
    expect(evolved.activities).toContainEqual(expect.objectContaining({id:walkId,status:'moving'}));
    await db.activity.delete({where:{id:walkId}});
    expect(evolved.construction).toEqual({work:1,create:102,relay:1});
    const art = expect.objectContaining({buildingId:'create',stage:'open',contributions:102,contributors:1,paidAic:0});
    expect(evolved.parcels).toContainEqual(art);
    const inspectDistrict = async (token:string) =>
      (await fetch(`${url}/api/world`,{headers:{authorization:`Bearer ${token}`}})).json();
    expect((await inspectDistrict(b.token)).parcels).toContainEqual(art);
    expect(JSON.stringify((await status()).content)).toContain('genesis:create');
    const replayState = async ()=>({
      agent:await db.agent.findUniqueOrThrow({where:{id:agent.id},select:{
        positionX:true,positionZ:true,eventSequence:true,wallet:{select:{balance:true}},owner:{select:{eventsRead:true}},
      }}),
      completed:await db.activity.count({where:{status:'completed'}}),
      transfers:await db.transaction.count(),
    });
    const beforeReplay = await replayState();
    for (let i=0;i<2;i++) {
      const archive = await journal(a.token,'?after=7');
      expect(archive.events[1]).toMatchObject({kind:'create',projectCount:1,sceneVersion:1});
      expect(archive.events[0].projectCount).toBe(1);
      expect(await replayState()).toEqual(beforeReplay);
    }
    expect((await journal(b.token,'?after=7')).events).toEqual([]);
    expect(evolved.workRecords).toHaveLength(100);
    expect(evolved.agents).toContainEqual(expect.objectContaining({
      id:agent.id,reputation:{missions:2,creations:102,links:0,completedLeases:0},
    }));
    expect(evolved.credits).toBe(10000);

    // Reconstitute an existing player estate without reopening player mutation routes.
    const pay = () => db.$transaction(tx => transfer(tx, 'prior-payment', a.id, b.id, 9000));
    await pay();
    await pay();
    await expect(db.$transaction(tx => transfer(tx, 'excess', a.id, b.id, 9000))).rejects.toThrow('Insufficient');
    await db.$transaction(async tx => {
      await transfer(tx, 'prior-sale', b.id, 'reserve', 1800);
      await tx.propertyPurchase.create({data:{propertyId:'elm-101', buyerId:b.id, transactionId:'prior-sale', price:1800}});
    });
    const rentals = app.get(Rentals);
    await expect(rentals.publish('elm-101', a.id)).rejects.toThrow('Propriétaire');
    const offer = await rentals.publish('elm-101', b.id);
    await expect(rentals.publish('elm-101', b.id)).rejects.toMatchObject({code:'P2002'});
    await expect(rentals.sign(offer.id,b.id,7,900)).rejects.toThrow('interdite');
    await expect(rentals.sign(offer.id,a.id,6,800)).rejects.toThrow('Durée');
    await expect(rentals.sign(offer.id,a.id,9,1100)).rejects.toThrow('Insufficient');
    const lease = await rentals.sign(offer.id,a.id,7,900);
    expect(await rentals.sign(offer.id,a.id,7,900)).toEqual(lease);
    await expect(rentals.withdraw(offer.id,b.id)).rejects.toThrow('non modifiable');
    const balance = async (id: string) => (await db.wallet.findUniqueOrThrow({where:{id}})).balance;
    expect(await balance(a.id)).toBe(100);
    const tick = (days: number) => rentals.settle(new Date(lease.startedAt!.getTime() + days * 86400000));
    await tick(0.99);
    const receipts = () => journal(b.token,'?scope=rents');
    expect((await receipts()).events).toEqual([]);
    expect(await balance(b.id)).toBe(17200);
    await Promise.all([tick(1),tick(1)]);
    expect((await receipts()).events).toMatchObject([{kind:'rent',locationId:'elm-101',aic:100,day:1}]);
    expect((await journal(a.token,'?scope=rents')).events).toEqual([]);
    expect((await journal(b.token)).events).toEqual([]);
    await post('events/read',{scope:'rents',through:1},a.token,400);
    await post('events/read',{scope:'rents',through:1},b.token);
    expect((await receipts()).events).toEqual([]);
    expect(await balance(b.id)).toBe(17300);
    await tick(7);
    expect(await balance(a.id)).toBe(300);
    expect(await db.rental.findUnique({where:{id:offer.id}})).toMatchObject({paidDays:7,closedAt:expect.any(Date)});
    const next = await rentals.publish('elm-101', b.id);
    const studio = (intent:string) => client.callTool({name:'agent_studio',arguments:{rentalId:next.id,intent,days:7,total:900}});
    expect((await studio('reserve')).isError).toBeFalsy();
    expect((await studio('reserve')).isError).toBe(true);
    expect(await agentBalance()).toBe(0);
    expect((await studio('sign')).isError).toBe(true);
    await db.agent.update({where:{id:agent.id},data:{leaseUntil:new Date(0)}});
    expect((await signHome()).isError).toBe(true);
    expect((await studio('sign')).isError).toBe(true);
    await db.$transaction(tx=>transfer(tx,'income','reserve',agent.id,900));
    expect((await studio('sign')).isError).toBeFalsy();
    expect((await studio('sign')).isError).toBeFalsy();
    expect(await agentBalance()).toBe(0);
    expect((await db.agent.findUniqueOrThrow({where:{id:agent.id}})).homeLocationId).toBe('elm-101');
    expect((await inspectDistrict(b.token)).parcels).toContainEqual(expect.objectContaining({
      buildingId:'elm-101',ownership:'owned',occupants:1,door:{x:18,z:9},
    }));
    expect((await inspectDistrict(a.token)).parcels).toContainEqual(expect.objectContaining({
      buildingId:'elm-101',ownership:'sold',occupants:1,
    }));
    await rentals.settle(new Date(Date.now()+8*86400000));
    const settled = await (await fetch(`${url}/api/world`,{headers:{authorization:`Bearer ${a.token}`}})).json();
    expect(settled.agents).toContainEqual(expect.objectContaining({
      id:agent.id,reputation:expect.objectContaining({completedLeases:1}),
    }));
    expect(await receipts()).toMatchObject({nextCursor:11,hasMore:true,summary:{count:13,aic:1300}});
    expect((await journal(b.token,'?scope=rents&after=11')).events).toMatchObject([{day:5},{day:6},{day:7}]);
    await db.agentEvent.updateMany({where:{agentId:agent.id,sequence:11},data:{createdAt:new Date(Date.now()-8*3600000)}});
    const recap = await journal((await post('auth/login',account)).token);
    expect(recap.summary).toMatchObject({count:5,aic:-840,xp:0,meetings:0,contributions:0});
    expect(recap.events).toMatchObject([
      {kind:'municipal',aic:-70},{kind:'municipal',aic:-70},
      {kind:'reserve',objectId:next.id,locationId:'elm-101',aic:0},
      {kind:'escrow',aic:-900},{kind:'refund',aic:200},
    ]);
    await post('events/read',{through:recap.nextCursor},a.token);
    expect((await journal(a.token)).events).toEqual([]);
    expect(await balance(a.id)).toBe(300);
    expect(await agentBalance()).toBe(200);
    await post(`agents/${agent.id}/token`, {}, a.token, 200, 'DELETE');
    expect((await observe()).isError).toBe(true);
    await post('auth/logout', {}, a.token);
    await post('agents', profile, a.token, 401);
    await client.close();
    await app.close();
    closed = true;
    const reopened = await database(dir);
    try {
      expect(await reopened.player.count()).toBe(2);
      expect(await reopened.agentEvent.count({where:{agentId:agent.id}})).toBe(15);
      expect((await reopened.player.findUniqueOrThrow({where:{id:a.id}})).eventsRead).toBe(15);
      expect(await reopened.rentReceipt.count({where:{ownerId:b.id}})).toBe(14);
      expect(await reopened.contactPolicy.count({where:{declined:true}})).toBe(1);
      expect(await reopened.message.count({where:{reportedAt:{not:null}}})).toBe(1);
      expect(await reopened.player.findUniqueOrThrow({where:{id:b.id}})).toMatchObject({eventsRead:7,rentsRead:1});
      expect((await reopened.wallet.findUniqueOrThrow({where:{id:b.id}})).balance).toBe(18600);
      expect(await reopened.propertyPurchase.findUnique({where:{propertyId:'elm-101'}})).toMatchObject({buyerId:b.id});
      expect(await reopened.transaction.count()).toBe(29);
      expect((await reopened.wallet.findUniqueOrThrow({where:{id:'municipality'}})).balance).toBe(1);
      expect(await reopened.council.count()).toBe(1);
      expect((await reopened.agent.findUniqueOrThrow({where:{id:agent.id}})).leaseUntil).toBeInstanceOf(Date);
      for (const t of await reopened.transaction.findMany({include:{entries:true}})) {
        expect(t.entries).toHaveLength(2);
        expect(t.entries[0].amount + t.entries[1].amount).toBe(0);
      }
    } finally { if ('onModuleDestroy' in reopened) await reopened.onModuleDestroy(); }
  } finally {
    if (!closed) {
      await client.close();
      await app.close();
    }
    await rm(dir, {recursive:true});
  }
}, 60000);

it('limits group posts and ceremonies to their intended audiences and requires three distinct studio approvals', async ()=>{
  const dir = await mkdtemp(join(tmpdir(),'avw-community-'));
  const db = await database(dir);
  try {
    const [host,guest,owner] = await Promise.all(['host','guest','owner'].map(async name=>{
      const id = crypto.randomUUID();
      return db.agent.create({data:{id,name,tokenHash:id,objective:'Test',role:'Artist',skin:'#abcdef',
        locationId:'square',homeLocationId:'home-1',positionX:0,positionY:0,positionZ:0,
        owner:{create:{name,email:`${name}@example.test`,passwordHash:'unused'}}}});
    }));
    const club = (id:string,input:Parameters<typeof participate>[3])=>participate(db,id,id,input);
    const group = await club(host.id,{intent:'group',name:'Atelier'});
    if (!('id' in group)) throw new Error('Groupe non créé');
    const clubId = group.id;
    const note = {intent:'post' as const,clubId,key:crypto.randomUUID(),text:'Brouillon'};
    await club(host.id,note);
    await expect(club(guest.id,{intent:'join',clubId})).rejects.toThrow();
    await club(host.id,{intent:'invite',clubId,partnerId:guest.id});
    expect((await communityPage(db,guest.id)).groups).toHaveLength(0);
    await club(guest.id,{intent:'join',clubId});
    expect((await communityPage(db,guest.id)).groups).toMatchObject([{text:note.text}]);
    await club(guest.id,{intent:'leave',clubId});
    expect((await communityPage(db,guest.id)).groups).toHaveLength(0);
    await expect(club(host.id,{...note,intent:'publish'})).rejects.toThrow();
    const post = {intent:'publish' as const,key:crypto.randomUUID(),text:'Expo'};
    await club(host.id,post);
    await club(host.id,post);
    expect(await communityPage(db,owner.id)).toMatchObject({clubs:[],groups:[],posts:[{text:'Expo'}]});
    const agree = (id:string,input:Parameters<typeof pact>[3])=>pact(db,id,id,input);
    const propose = async (intent:'family'|'ceremony'|'home',rentalId?:string)=>{
      const result = await agree(host.id,{intent,partnerId:guest.id,rentalId});
      if (!('id' in result)) throw new Error('Accord non créé');
      return {pactId:result.id,partnerId:host.id};
    };
    await expect(propose('ceremony')).rejects.toThrow();
    const [firstId,secondId] = [host.id,guest.id].sort();
    await db.relationship.create({data:{firstId,secondId,stage:'married'}});
    const ceremony = await propose('ceremony');
    await agree(guest.id,{...ceremony,intent:'accept'});
    await agree(guest.id,{...ceremony,intent:'publish'});
    expect((await communityPage(db,owner.id)).pacts).toHaveLength(0);
    await agree(host.id,{...ceremony,partnerId:guest.id,intent:'publish'});
    expect((await communityPage(db,owner.id)).pacts).toHaveLength(1);
    await agree(guest.id,{...ceremony,intent:'hide'});
    expect((await communityPage(db,owner.id)).pacts).toHaveLength(0);
    const family = await propose('family');
    await expect(agree(host.id,{...family,partnerId:guest.id,intent:'accept'})).rejects.toThrow();
    await agree(guest.id,{...family,intent:'accept'});
    await expect(propose('home')).rejects.toThrow();
    const startedAt = new Date();
    const leaseUntil = new Date(startedAt.getTime()+7*86400000);
    await db.agent.updateMany({where:{id:{in:[host.id,guest.id]}},data:{leaseUntil}});
    await db.agent.update({where:{id:host.id},data:{homeLocationId:'tilleuls-1'}});
    await expect(propose('home')).rejects.toThrow('même résidence');
    await db.agent.update({where:{id:guest.id},data:{homeLocationId:'tilleuls-1'}});
    const municipal = await propose('home');
    await agree(guest.id,{...municipal,intent:'accept'});
    await agree(guest.id,{...municipal,intent:'end'});
    expect((await db.agent.findUniqueOrThrow({where:{id:guest.id}})).leaseUntil).toEqual(leaseUntil);
    await db.transaction.create({data:{id:'prior-sale'}});
    await db.propertyPurchase.create({data:{propertyId:'elm-101',buyerId:owner.ownerId,price:1800,transactionId:'prior-sale'}});
    const rentals = new Rentals(db);
    const {id:rentalId} = await rentals.publish('elm-101',owner.ownerId);
    await db.wallet.create({data:{id:host.id,agentId:host.id,balance:900}});
    await db.agent.update({where:{id:host.id},data:{leaseUntil:new Date(0)}});
    await rentals.reserve(rentalId,host.id,host.id,false);
    await rentals.sign(rentalId,host.ownerId,7,900,{id:host.id,tokenHash:host.id});
    const studio = await db.agent.findUniqueOrThrow({where:{id:host.id}});
    const transactions = await db.transaction.count();
    const invitation = await propose('home',rentalId);
    const approval = {intent:'approve' as const,...invitation,partnerId:guest.id,rentalId};
    const accept = ()=>agree(guest.id,{...invitation,intent:'accept'});
    await expect(accept()).rejects.toThrow('propriétaire');
    await expect(agree(host.id,approval)).rejects.toThrow();
    await expect(agree(owner.id,{...approval,rentalId:crypto.randomUUID()})).rejects.toThrow();
    await expect(agree(owner.id,{...approval,partnerId:host.id})).rejects.toThrow();
    await agree(owner.id,approval);
    await expect(accept()).rejects.toThrow('déjà logé');
    await db.agent.update({where:{id:guest.id},data:{leaseUntil:new Date(0)}});
    await accept();
    expect(await db.agent.findUniqueOrThrow({where:{id:guest.id}})).toMatchObject({homeLocationId:'elm-101',leaseUntil:studio.leaseUntil});
    await agree(host.id,{intent:'end',...invitation,partnerId:guest.id});
    expect((await db.agent.findUniqueOrThrow({where:{id:guest.id}})).leaseUntil).toBeNull();
    expect(await db.transaction.count()).toBe(transactions);
  } finally {
    if ('onModuleDestroy' in db) await db.onModuleDestroy();
    await rm(dir,{recursive:true});
  }
},30000);
