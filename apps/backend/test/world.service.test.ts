import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WorldService } from '../src/world.service';
import { houses, parcels, passable } from '../src/district';
import { busRoutes, gathering, pavement, walkAt, walkingRoute } from '../../web/src/motion';

describe('WorldService', () => {
  let world: WorldService;
  beforeEach(() => {
    world = new WorldService();
    world.load({ id: 'maya', ownerId: 'player-1', name: 'Maya Chen', role: 'Artist', locationId: 'square', homeLocationId: 'home-1', leaseUntil:null, position: { x: 1, y: 0, z: 0 }, wallet: 420, status: 'idle', life: { energy: 82, hunger: 38, socialNeed: 61, comfort: 74, knowledge: 68, mood: 76, experience: 120 } });
  });
  it('places 100 stationary residents on distinct walkable spots around each destination',()=>{
    for (const location of world.snapshot().locations) {
      const points=Array.from({length:100},(_,i)=>gathering(location.position,i));
      expect(new Set(points.map(p=>`${p.x}:${p.z}`)).size,location.id).toBe(100);
      expect(points.every(p=>passable(p.x,p.z)),location.id).toBe(true);
    }
  });
  it('keeps observers synchronized across midnight without resetting the forecast', () => {
    const clock = vi.spyOn(Date,'now');
    try {
      clock.mockReturnValue(3599999);
      expect(world.snapshot().timeOfDay).toBeCloseTo(24);
      clock.mockReturnValue(3600000);
      expect(world.snapshot()).toMatchObject({timeOfDay:0,weather:'clear'});
      clock.mockReturnValue(5400000);
      expect(new WorldService().snapshot()).toMatchObject({timeOfDay:12,weather:world.snapshot().weather});
    } finally { clock.mockRestore(); }
  });
  it('aligns building arrivals with walkable entrances, walls and furniture', () => {
    for (const h of houses) {
      const arrival = world.snapshot().locations.find(l=>l.id===h.id)!.position;
      for (let z=arrival.z;z>=h.z;z-=.1) expect(passable(arrival.x,z)).toBe(true);
      expect(passable(h.door.x+1,h.door.z)).toBe(false);
      expect(passable(h.x,h.z-2)).toBe(false);
      expect(passable(h.x+2,h.z)).toBe(false);
    }
  });
  it('clamps walking progress and turns by distance rather than by waypoint count',()=>{
    const path=[{x:0,z:0},{x:2,z:0},{x:2,z:6}];
    expect(walkAt(path,-1)).toEqual({x:0,z:0,yaw:Math.PI/2});
    expect(walkAt(path,.5)).toEqual({x:2,z:2,yaw:0});
    expect(walkAt(path,2)).toEqual({x:2,z:6,yaw:0});
  });
  it('routes every animated walk between district destinations around obstacles',()=>{
    const locations=world.snapshot().locations;
    const blocked:string[]=[];
    for(const start of locations) for(const end of locations) {
      const path=walkingRoute(start.position,end.position);
      const target=pavement(end.position);
      const arrival=walkAt(path,1);
      expect(arrival.x).toBeCloseTo(target.x);
      expect(arrival.z).toBeCloseTo(target.z);
      for(let i=0;i<=500;i++) {
        const p=walkAt(path,i/500);
        if(!passable(p.x,p.z)) {
          blocked.push(`${start.id} → ${end.id} (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`);
          break;
        }
      }
    }
    expect(blocked).toEqual([]);
  });
  it.each([['library','study'],['office','mine']] as const)('opens %s to visitors and activities', (id,type) => {
    const agent = world.snapshot().agents[0];
    const move = world.moveAgent(agent.id,id);
    world.complete(agent,move.type,id);
    const lot = parcels([], [{...agent,leaseUntil:null}], []).find(p=>p.buildingId===id);
    expect(lot).toMatchObject({ownership:'public',occupants:1,stage:'open'});
    expect(agent.position.x).toBe(lot!.x);
    expect(agent.position.z).toBeGreaterThan(lot!.z+3);
    for(let z=lot!.z+8.2;z>lot!.z;z-=.1) expect(passable(lot!.x,z)).toBe(true);
    expect(world.startActivity(agent.id,type,id).status).toBe('in_progress');
  });
  it.each([
    ['hospital','care',{comfort:94,energy:92}],
    ['school','class',{knowledge:83}],
  ] as const)('applies %s benefits only on site and on completion', (id,type,effect) => {
    const agent = world.snapshot().agents[0];
    expect(()=>world.startActivity(agent.id,type,'square')).toThrow('Wrong service location');
    agent.locationId=id;
    const before={...agent.life};
    const activity=world.startActivity(agent.id,type,id);
    expect(agent.life).toEqual(before);
    world.complete(agent,activity.type,activity.locationId);
    expect(agent.life).toEqual({...before,...effect});
    expect(agent.status).toBe('idle');
  });
  it('requires the posted price and the right outlet before starting a food purchase', () => {
    const agent=world.snapshot().agents[0];
    agent.locationId='supermarket';
    expect(()=>world.startActivity(agent.id,'groceries','supermarket')).toThrow('Confirmer');
    expect(()=>world.startActivity(agent.id,'groceries','supermarket',11)).toThrow('Confirmer');
    expect(()=>world.startActivity(agent.id,'meal','supermarket',12)).toThrow('Wrong service location');
    expect(agent.status).toBe('idle');
    const order=world.startActivity(agent.id,'groceries','supermarket',12);
    world.complete(agent,order.type,order.locationId);
    expect(agent.life.hunger).toBe(3);
  });
  it.each([
    ['L1',['station','library','station']],
    ['L2',['school','farm','orchard','factory','south','school']],
  ] as const)('runs %s without walking energy or early arrival', (_,stops) => {
    const agent = world.snapshot().agents[0];
    expect(()=>world.startActivity(agent.id,'ride','square')).toThrow('Wrong service location');
    agent.locationId=stops[0];
    for (const [i,to] of stops.slice(1).entries()) {
      const from=stops[i];
      const ride=world.startActivity(agent.id,'ride',from);
      expect(ride.locationId).toBe(to);
      const path=busRoutes[to];
      for (const [stop,t] of [[from,0],[to,1]] as const) {
        const p=walkAt(path,t);
        const entrance=houses.find(h=>h.id===stop)!.approach;
        expect(Math.hypot(p.x-entrance.x,p.z-entrance.z)).toBeLessThan(4);
      }
      expect(agent).toMatchObject({status:'moving',locationId:from});
      expect(()=>world.moveAgent(agent.id,'park')).toThrow('Agent busy');
      world.complete(agent,ride.type,ride.locationId);
      expect(agent).toMatchObject({locationId:to,status:'idle',life:{energy:82},
        position:houses.find(h=>h.id===to)!.approach});
    }
  });
  it('restricts sleep to a leased residence and halves rest without housing', () => {
    const agent = world.snapshot().agents[0];
    expect(() => world.moveAgent(agent.id,'home-1')).toThrow('Bail requis');
    agent.locationId = 'home-1';
    expect(() => world.startActivity(agent.id,'sleep','home-1')).toThrow('Sommeil');
    agent.life.energy = 10;
    world.complete(agent,'rest','home-1');
    expect(agent.life.energy).toBe(19);
    agent.leaseUntil = new Date(Date.now()+86400000).toISOString();
    world.startActivity(agent.id,'sleep','home-1');
    world.complete(agent,'sleep','home-1');
    expect(agent.life.energy).toBe(37);
  });
  it.each(['solar', 'mine', 'relay'] as const)('requires enough energy and charges it on completion: %s', type => {
    const agent = world.snapshot().agents[0];
    const mission = world.snapshot().missions.find(m => m.type === type)!;
    agent.locationId = mission.locationId;
    agent.life.energy = mission.energy - 1;
    expect(() => world.startActivity(agent.id, type, agent.locationId)).toThrow('Insufficient energy');
    agent.life.energy++;
    world.startActivity(agent.id, type, agent.locationId);
    expect(agent.life.energy).toBe(mission.energy);
    world.complete(agent, type, agent.locationId);
    expect(agent.life.energy).toBe(0);
  });

  it('creates an authoritative snapshot with district locations and agents', () => {
    const snapshot = world.snapshot();
    expect(snapshot.district).toBe('Agentora District');
    expect(snapshot.locations.map((location) => location.id)).toContain('cafe');
    expect(snapshot.agents.map(a => a.id)).toEqual(['maya']);
  });

  it('rejects movement to unknown locations', () => {
    expect(() => world.moveAgent('maya', 'moon')).toThrow('Destination not found');
  });

  it('keeps the original location until the server settles movement', () => {
    const activity = world.moveAgent('maya', 'cafe');
    expect(activity.status).toBe('moving');
    expect(world.snapshot().agents.find((agent) => agent.id === 'maya')?.status).toBe('moving');
    const maya = world.snapshot().agents.find((agent) => agent.id === 'maya')!;
    expect(maya.locationId).toBe('square');
    expect(() => world.startActivity('maya','work','square')).toThrow();
    world.complete(maya, activity.type, activity.locationId);
    expect(maya?.locationId).toBe('cafe');
    expect(maya?.status).toBe('idle');
  });

  it('only starts activities while the agent is at the location', () => {
    expect(() => world.startActivity('maya', 'study', 'library')).toThrow('Agent must be at the activity location');
  });
});