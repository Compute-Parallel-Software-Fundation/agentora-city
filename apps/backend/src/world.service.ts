import { BadRequestException, Injectable, NotFoundException, Scope } from '@nestjs/common';
import { Activity, activityExperience, Agent, communityWork, economyVersion, foodJobs, foodOffers, missions, services, supplyJobs, Vector3, WorldLocation, WorldSnapshot } from './types';
import { randomUUID } from 'node:crypto';
import { blueprints, buildJobs, houses } from './district';

@Injectable({ scope: Scope.REQUEST })
export class WorldService {
  private readonly locations: WorldLocation[] = [
    { id: 'square', name: 'Public Square', kind: 'square', position: { x: 0, y: 0, z: 0 }, access: 'public' },
    { id: 'park', name: 'Agentora Park', kind: 'park', position: { x: -11, y: 0, z: 7 }, access: 'public' },
    { id:'gardens', name:'Jardins communautaires', kind:'gardens', position:{x:-18,y:0,z:11}, access:'public' },
    { id: 'home-1', name: 'Résidence municipale', kind: 'home', position: { x: 6, y: 0, z: 11 }, access: 'residential' },
    ...blueprints.map((b):WorldLocation=>({id:`site-${b.id}`,name:`Chantier · ${b.title}`,kind:'site',
      position:{x:b.x,y:0,z:b.z+5},access:'public'})),
    ...houses.map(({id,approach,public:isPublic,title}): WorldLocation => {
      if (isPublic) {
        const names:Record<string,string> = {cafe:'Northstar Cafe',library:'District Library',office:'Community Office'};
        return {id,name:names[id]??title,kind:id,access:'public',position:{...approach}};
      }
      return {id,name:id.startsWith('elm-')?`Studio Elm ${id.slice(4)}`:title,kind:'home',access:'residential',position:{...approach}};
    }),
  ];
  private readonly agents = new Map<string, Agent>();
  private readonly activities = new Map<string, Activity>();

  snapshot(): WorldSnapshot {
    const now = Date.now();
    // An Agentora day lasts one real hour; all observers use the same server clock.
    const timeOfDay = (now % 3600000) / 150000;
    const forecast = ['clear','clear','cloudy','rain','cloudy','clear','clear'] as const;
    const weather = forecast[Math.floor(now/600000) % forecast.length];
    return { parcels:[], relationships: [], construction: {}, missions, district: 'Agentora District', weather, timeOfDay, locations: this.locations, agents: [...this.agents.values()], activities: [...this.activities.values()], workRecords: [] };
  }

  load(agent: Agent) {
    this.agents.set(agent.id, agent);
  }

  moveAgent(agentId: string, destinationId: string): Activity {
    const agent = this.agents.get(agentId);
    if (!agent) throw new NotFoundException('Agent not found');
    const destination = this.locations.find((location) => location.id === destinationId);
    if (!destination) throw new NotFoundException('Destination not found');
    if (agent.status !== 'idle') throw new BadRequestException('Agent busy');
    if (destination.access === 'residential' && (!agent.leaseUntil || destination.id !== agent.homeLocationId)) throw new BadRequestException('Bail requis');
    const distance = this.distance(agent.position, destination.position);
    const activity: Activity = { id: randomUUID(), agentId, locationId: destinationId, type: 'walk', status: 'moving', startTime: new Date().toISOString(), durationSeconds: Math.max(1, Math.round(distance / 4)) };
    this.activities.set(activity.id, activity);
    agent.status = 'moving';
    agent.life.energy = Math.max(0, agent.life.energy - 2);
    return activity;
  }

  startActivity(agentId: string, type: Activity['type'], locationId: string, confirmedPrice?:number): Activity {
    const agent = this.agents.get(agentId);
    if (!agent) throw new NotFoundException('Agent not found');
    if (!this.locations.some((location) => location.id === locationId)) throw new NotFoundException('Location not found');
    if (agent.locationId !== locationId) throw new BadRequestException('Agent must be at the activity location');
    if (agent.status !== 'idle' || type === 'walk') throw new BadRequestException('Invalid activity or busy agent');
    if (type === 'sleep' && (!agent.leaseUntil || locationId !== agent.homeLocationId)) throw new BadRequestException('Sommeil réservé au domicile avec bail actif');
    const mission = missions.find(m => m.type === type);
    if (mission && mission.locationId !== locationId) throw new BadRequestException('Wrong mission site');
    if (mission && agent.life.energy < mission.energy) throw new BadRequestException('Insufficient energy');
    const catalog = [...services,...foodJobs,...foodOffers];
    const service = catalog.find(s=>s.type===type && s.locationId===locationId) ?? supplyJobs.find(j=>j.type===type) ?? buildJobs.find(j=>j.type===type);
    if (!service && catalog.some(s=>s.type===type)) throw new BadRequestException('Wrong service location');
    if (service && 'price' in service) {
      if (confirmedPrice!==service.price) throw new BadRequestException(`Confirmer le prix : ${service.price} AIC`);
    } else if (confirmedPrice!==undefined) throw new BadRequestException('Aucun achat pour cette activité');
    if (service && 'energy' in service && agent.life.energy<service.energy) throw new BadRequestException('Insufficient energy');
    const durationSeconds = service?.durationSeconds ?? mission?.durationSeconds ?? (type === 'sleep' ? 8 : type === 'work' ? communityWork.durationSeconds : 4);
    const riding = service?.type==='ride';
    const activity: Activity = { id: randomUUID(), agentId, locationId:riding?service.destinationId:locationId, type, status:riding?'moving':'in_progress', startTime: new Date().toISOString(), durationSeconds };
    this.activities.set(activity.id, activity);
    agent.status = riding ? 'moving' : type === 'sleep' || type === 'rest' || type==='care' ? 'resting' : 'working';
    return activity;
  }

  complete(agent: Agent, type: string, locationId: string, version=economyVersion): void {
    if (type === 'walk' || type === 'ride') {
      const target = this.locations.find(l => l.id === locationId);
      if (!target) throw new NotFoundException('Destination not found');
      agent.position = target.position;
      agent.locationId = locationId;
    }
    agent.status = 'idle';
    const life = agent.life;
    if (type === 'care') {
      life.comfort = Math.min(100,life.comfort+20);
      life.energy = Math.min(100,life.energy+10);
    }
    if (type === 'class') life.knowledge = Math.min(100,life.knowledge+15);
    if (type === 'groceries') life.hunger = Math.max(0,life.hunger-35);
    if (type === 'meal') {
      life.hunger = Math.max(0,life.hunger-30);
      life.mood = Math.min(100,life.mood+5);
    }
    const job = foodJobs.find(j=>j.type===type && j.locationId===locationId) ?? supplyJobs.find(j=>j.type===type) ?? buildJobs.find(j=>j.type===type);
    if (job) {
      life.energy -= job.energy;
      life.hunger = Math.min(100,life.hunger+job.energy);
    }
    if (type === 'sleep' || type === 'rest') life.energy = Math.min(100, life.energy + (agent.leaseUntil ? 18 : 9));
    if (type === 'eat') life.hunger = Math.max(0, life.hunger - 25);
    if (type === 'study') life.knowledge = Math.min(100, life.knowledge + 8);
    if (type === 'socialize') life.socialNeed = Math.min(100, life.socialNeed + 12);
    if (type==='outing' || type==='childcare') {
      life.mood=Math.min(100,life.mood+6);
      life.socialNeed=Math.min(100,life.socialNeed+10);
    }
    if (type === 'create') { life.experience += 10; life.mood = Math.min(100, life.mood + 5); }
    if (type === 'work') life.energy = Math.max(0, life.energy - 8);
    const mission = missions.find(m => m.type === type);
    if (mission) life.energy -= mission.energy;
    life.experience += activityExperience(type,version);
  }
  private distance(a: Vector3, b: Vector3): number { return Math.hypot(a.x - b.x, a.z - b.z); }
}