import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { decide, pendingBudget, remember } from '../dist/memory.js';
import { matches } from '../dist/meetings.js';
import { fundingRound, shortages, stillNeeded, supplyRound } from '../dist/supply.js';
import { schedule } from '../dist/routine.js';
import { familyRound, outing, stillAvailable } from '../dist/society.js';
import { chooseLocal } from '../dist/ollama.js';
import { concurrency, modelRound, pool } from '../dist/workers.js';

test('100 residents share ten workers; failures stay isolated and indices survive completion order',async()=>{
  const ids=Array.from({length:100},(_,i)=>i);
  let active=0,peak=0;
  const results=await pool(ids,concurrency,async i=>{
    peak=Math.max(peak,++active);
    await new Promise(resolve=>setTimeout(resolve,i%4));
    active--;
    if (i===11) throw new Error('offline');
    return i;
  });
  assert.equal(peak,10);
  assert.equal(results[11].status,'rejected');
  assert.deepEqual(results.map(r=>r.value),ids.map(i=>i===11?undefined:i));
});

test('ten eligible rounds rotate across 100 residents without spending slots on social or rules-only cycles',()=>{
  const selected=[];
  for(let round=0;round<15;round++) {
    const model=modelRound(100,round,false);
    const disabled=modelRound(100,round,true);
    for(let i=99;i>=0;i--) {
      if(model.claim(i)) selected.push(i);
      assert.equal(model.claim(i),false);
      assert.equal(disabled.claim(i),false);
    }
    assert.equal(model.used,round%3===0?0:10);
  }
  assert.equal(new Set(selected).size,100);
});

test('meeting selection respects exclusions, recent visits and venue preferences',()=>{
  const visitor = (id,preferred='cafe')=>({id,preferred,avoid:new Set(),recent:[]});
  const a = visitor('a'), b = visitor('b'), c = visitor('c','park'), d = visitor('d');
  b.avoid.add('a');
  assert.deepEqual(matches([a,b,c,d])[0],[a,d]);
  a.friends=new Set(['c']);
  c.friends=new Set(['a']);
  assert.deepEqual(matches([a,b,c,d])[0],[a,c]);
  c.avoid.add('a');
  assert.deepEqual(matches([a,b,c,d])[0],[a,d]);
  c.avoid.clear();
  a.recent.push('d');
  assert.deepEqual(matches([a,b,c,d])[0],[a,c]);
  assert.deepEqual(matches([a,b]),[]);
});

const missions = [
  {type:'relay',reward:35,energy:10,locationId:'square'},
  {type:'mine',reward:85,energy:22,locationId:'office'},
];
const agent = {id:randomUUID(), objective:'Public art', wallet:100, reservation:null,
  leaseUntil:'2027-01-01', life:{energy:50,hunger:10}};
const empty = async after=>({events:[],nextCursor:after,hasMore:false});
const foodJobs = [
  {type:'harvest',locationId:'gardens',energy:6},
  {type:'pack',locationId:'station',energy:4},
  {type:'deliver',locationId:'supermarket',energy:3},
  {type:'deliver',locationId:'cafe',energy:3},
];
const city = (stock={})=>({foodJobs,foodStock:{cafe:0,supermarket:0,harvested:0,packed:0,...stock}});

test('construction protects savings, rent and reservations and caps the remaining pledges',()=>{
  const pledge=fundingRound();
  const resident={...agent,wallet:150};
  const b={id:'cedres',stage:'funding',threshold:10,population:10,contributed:false,funded:20};
  const status={builds:[b]};
  for (const changes of [{wallet:149},{leaseUntil:null},{reservation:{}}])
    assert.equal(pledge(status,{...resident,...changes},70),undefined);
  for (const changes of [{population:9},{contributed:true},{funded:30}])
    assert.equal(pledge({builds:[{...b,...changes}]},resident,70),undefined);
  assert.deepEqual(pledge(status,resident,70),{buildId:'cedres',amount:10,savingsGoal:70});
  assert.equal(pledge(status,resident,70),undefined);
});

test('a funded step recruits once and is checked again after travel',()=>{
  const job={type:'blocks',locationId:'factory',energy:5};
  const b={id:'atelier',funded:30,busy:false,job};
  const status={...city({supermarket:1,cafe:1}),builds:[b]};
  const assign=supplyRound();
  const chosen=assign(status,agent);
  assert.deepEqual(chosen,{...job,buildId:'atelier'});
  assert.equal(assign(status,agent),undefined);
  assert.ok(stillNeeded(chosen,status));
  b.busy=true;
  assert.equal(stillNeeded(chosen,status),false);
});

test('shortages consume available lots first and stop once both shops have stock',()=>{
  assert.deepEqual(shortages(city({packed:1,harvested:1})),[foodJobs[2],foodJobs[1]]);
  assert.deepEqual(shortages(city({supermarket:1,packed:2})),[foodJobs[3]]);
  assert.deepEqual(shortages(city({cafe:2,supermarket:1})),[]);
});

test('after travel agents skip obsolete work and keep the other shop eligible',()=>{
  assert.equal(stillNeeded(foodJobs[0],city({packed:1,harvested:1})),false);
  assert.equal(stillNeeded(foodJobs[1],city({harvested:0})),false);
  assert.equal(stillNeeded(foodJobs[2],city({packed:1,supermarket:1})),false);
  assert.equal(stillNeeded(foodJobs[3],city({packed:1,supermarket:1})),true);
});

test('three cycles restore both shops from an empty chain without purchases',()=>{
  const stock=city().foodStock;
  const actions=[];
  for(let cycle=0;cycle<4;cycle++){
    const assign=supplyRound();
    const jobs=Array.from({length:10},()=>assign(city(stock),{...agent,locationId:'office'})).filter(Boolean);
    actions.push(jobs.map(j=>j.type));
    for(const job of jobs){
      assert.ok(stillNeeded(job,city(stock)));
      if(job.type==='harvest') stock.harvested++;
      if(job.type==='pack'){stock.harvested--;stock.packed++;}
      if(job.type==='deliver'){stock.packed--;stock[job.locationId]++;}
    }
  }
  assert.deepEqual(actions,[['harvest','harvest'],['pack','pack'],['deliver','deliver'],[]]);
  assert.deepEqual(stock,{harvested:0,packed:0,cafe:1,supermarket:1});
});

test('a shared cycle reserves each shortage once and skips tired or hungry agents',()=>{
  const assign=supplyRound();
  const snapshot=city({harvested:1});
  for(const life of [{energy:24,hunger:10},{energy:50,hunger:70}]) {
    assert.equal(assign(snapshot,{life,locationId:'station'}),undefined);
  }
  const workers=Array.from({length:10},()=>assign(snapshot,{...agent,locationId:'office'}));
  assert.deepEqual(workers.filter(Boolean),[foodJobs[1],foodJobs[0]]);
  assert.deepEqual(supplyRound()(city({packed:2}),{...agent,locationId:'station'}),foodJobs[2]);
});
const event = (sequence,kind)=>({sequence,kind,createdAt:new Date().toISOString(),
  objectId:randomUUID(),locationId:'square',aic:0,xp:10});

async function directory(t) {
  const dir = await mkdtemp(join(tmpdir(),'avw-memory-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}

test('a delivered budget guides the next mission once, without overriding rest or housing',async t=>{
  const memory = await remember(await directory(t),agent,empty);
  const ready = event(1,'budgetReady');
  memory.memories.push({fact:ready,note:''});
  assert.equal(pendingBudget(memory,missions),ready.objectId);
  assert.equal(decide(agent,memory,missions,'relay').type,'relay');
  assert.equal(decide({...agent,life:{energy:5,hunger:10}},memory,missions,'relay'),'rest');
  assert.equal(decide({...agent,reservation:{}},memory,missions,'relay').type,'mine');
  memory.memories.push({fact:event(2,'relay'),note:''});
  assert.equal(pendingBudget(memory,missions),undefined);
  assert.equal(decide(agent,memory,missions),'create');
});

test('one parent per day, late fallback and no stale participation after travel',()=>{
  const child={day:2,homeId:randomUUID(),preferredId:'a',locationId:'park',status:'due',confirmedAt:null};
  const city={timeOfDay:10,children:[child],agenda:{day:2,locationId:'square',joined:false}};
  const care=familyRound();
  assert.equal(care(city,'a'),undefined);
  child.confirmedAt=new Date().toISOString();
  assert.equal(care(city,'b'),undefined);
  const plan=care(city,'a');
  assert.equal(plan.type,'childcare');
  assert.equal(outing(city,'explorer'),undefined);
  const party=outing(city,'sociable');
  assert.ok(stillAvailable(city,party));
  city.timeOfDay=17;
  assert.equal(care(city,'b'),undefined);
  assert.equal(familyRound()(city,'b').type,'childcare');
  child.status='completed';
  city.agenda.day++;
  assert.equal(stillAvailable(city,plan),false);
  assert.equal(stillAvailable(city,party),false);
});

test('social habits persist across restarts and change with confirmed creative activity',async t=>{
  const dir=await directory(t);
  const log=kinds=>async after=>({events:kinds.map((kind,i)=>event(after+i+1,kind)),nextCursor:after+kinds.length,hasMore:false});
  await remember(dir,agent,log(['meet','outing','meet']));
  assert.equal((await remember(dir,agent,empty)).personality,'sociable');
  const changed=await remember(dir,agent,log(['create','create','create']));
  assert.equal(changed.personality,'creative');
  assert.equal(changed.savingsGoal,70);
});

test('career totals survive the 50-entry window and do not double count after restart',async t=>{
  const dir=await directory(t);
  const state=await remember(dir,agent,async after=>{
    const count=after===0?50:3;
    return {events:Array.from({length:count},(_,i)=>event(after+i+1,'create')),
      hasMore:after===0,nextCursor:after+count};
  });
  assert.equal(state.memories.length,50);
  assert.equal((await remember(dir,agent,empty)).career.totals.create,53);
});

test('city hours drive home, meals, work, leisure and transit without buying anything',async t=>{
  const state=await remember(await directory(t),agent,empty);
  const resident={...agent,locationId:'square',homeLocationId:'elm-101',life:{energy:55,hunger:25,knowledge:30,socialNeed:68}};
  assert.deepEqual(schedule(23,resident,state),[{type:'sleep',locationId:'elm-101'}]);
  assert.equal(schedule(3,{...resident,leaseUntil:null},state)[0].type,'rest');
  assert.equal(schedule(7,resident,state)[0].type,'eat');
  assert.equal(schedule(10,resident,state)[0].type,'create');
  assert.equal(schedule(16,{...resident,locationId:'station'},state)[0].type,'ride');
  assert.deepEqual(schedule(10,{...resident,locationId:'south'},state)[0],{type:'ride',locationId:'south'});
  assert.equal(schedule(18,resident,state)[0].type,'socialize');
  assert.equal(schedule(15,{...resident,life:{...resident.life,energy:10}},state)[0].type,'rest');
});

test('Ollama can select a proposed action but cannot introduce a purchase or read private notes',async t=>{
  const state=await remember(await directory(t),agent,empty);
  state.memories.push({fact:event(1,'mine'),note:'private note'});
  const options=[{type:'explore',locationId:'park'},{type:'study',locationId:'library'}];
  let response='{"index":1}';
  const call=t.mock.method(globalThis,'fetch',async(url,request)=>{
    assert.equal(url,'http://127.0.0.1:11434/api/generate');
    assert.ok(!request.body.includes(agent.id) && !request.body.includes('private note'));
    return Response.json({done:true,response});
  });
  const warn=t.mock.method(console,'warn',()=>{});
  assert.equal(await chooseLocal(options,state,18,agent.life),options[1]);
  assert.equal(decide(agent,state,missions,undefined,true).type,'relay');
  response='{"index":1,"type":"meal","confirmedPrice":12}';
  assert.equal(await chooseLocal(options,state,18,agent.life),options[0]);
  assert.equal(warn.mock.callCount(),1);
  await chooseLocal([options[0]],state,18,agent.life);
  assert.equal(call.mock.callCount(),2);
});

test('personality changes decisions without overriding needs or a pending lease',async t=>{
  const memory = await remember(await directory(t),agent,empty);
  assert.equal(decide(agent,memory,missions),'create');
  assert.equal(decide(agent,{...memory,personality:'saver'},missions).type,'mine');
  assert.equal(decide({...agent,reservation:{}},memory,missions).type,'mine');
  assert.equal(decide({...agent,life:{energy:10,hunger:5}},memory,missions),'rest');
  assert.equal(decide({...agent,life:{energy:10,hunger:85}},memory,missions),'eat');
});

test('restart resumes after the last page; edits and forgetting stay local to one agent',async t=>{
  const dir = await directory(t);
  const state = await remember(dir,agent,async after=>({
    events:[event(after+1,after===0?'relay':'create')],nextCursor:after+1,hasMore:after===0,
  }));
  const path = join(dir,`${agent.id}.json`);
  assert.equal(decide(agent,state,missions).type,'mine');
  state.memories[1].note = 'Une œuvre sur la place';
  await writeFile(path,JSON.stringify(state));
  const reloaded = await remember(dir,agent,async after=>{
    assert.equal(after,2);
    return empty(after);
  });
  assert.deepEqual(reloaded,state);
  state.memories.pop();
  await writeFile(path,JSON.stringify(state));
  assert.equal(decide(agent,await remember(dir,agent,empty),missions),'create');
  const other = {...agent,id:randomUUID()};
  assert.deepEqual((await remember(dir,other,empty)).memories,[]);
  await writeFile(join(dir,`${other.id}.json`),await readFile(path));
  await assert.rejects(remember(dir,other,empty),/autre agent/);
  await assert.rejects(remember(dir,agent,async()=>({
    events:[event(4,'mine')],nextCursor:4,hasMore:false,
  })),/discontinue/);
  assert.equal((await remember(dir,agent,empty)).cursor,2);
});
