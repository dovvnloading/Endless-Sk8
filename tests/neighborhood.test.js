import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { NeighborhoodLife, PEDESTRIAN, DOG, PARKED_CAR } from '../src/neighborhood.js';
import { createPedestrian, createDog } from '../src/actors.js';
import { ROAD_ANGLE } from '../src/geometry.js';

test('walking envelopes contain bags, hats and the full animated gait', () => {
  for (let variant = 0; variant < 4; variant++) {
    const person = createPedestrian(variant);
    for (const direction of [0, Math.PI]) for (const roll of [-.013, 0, .013]) {
      person.rotation.set(ROAD_ANGLE, direction, roll);
      const bounds = new THREE.Box3().setFromObject(person, true);
      assert.ok(Math.max(-bounds.min.x, bounds.max.x) < PEDESTRIAN.halfWidth);
      assert.ok(Math.max(-bounds.min.z, bounds.max.z) < PEDESTRIAN.halfLength);
    }
    person.traverse(mesh => mesh.geometry?.dispose());
  }
  const dog = createDog();
  for (const direction of [0, Math.PI]) {
    dog.rotation.set(ROAD_ANGLE, direction, 0);
    const bounds = new THREE.Box3().setFromObject(dog, true);
    assert.ok(Math.max(-bounds.min.x, bounds.max.x) < DOG.halfWidth);
    assert.ok(Math.max(-bounds.min.z, bounds.max.z) < DOG.halfLength);
  }
  dog.traverse(mesh => mesh.geometry?.dispose());
});

test('sidewalk followers brake for slower neighbors and the dog keeps its own space', () => {
  const life = new NeighborhoodLife();
  const people = life.pedestrians.filter(p => p.side > 0);
  people.forEach((p,i) => {p.z=i*2; p.desiredSpeed=1-i*.15;});
  for (let t=0;t<1000;t++) life.update(.1,40);
  for (const p of life.pedestrians) for (const other of life.pedestrians) {
    if (p.id >= other.id || p.side !== other.side) continue;
    assert.ok(Math.abs(p.z-other.z) >= PEDESTRIAN.halfLength*2+PEDESTRIAN.gap-1e-6);
  }
  const owner=life.pedestrians.find(p=>p.hasDog);
  assert.equal(life.dog.z,owner.z+owner.direction*1.4);
});

test('people and parked cars remain separated across kilometers and restart seeks', () => {
  const life=new NeighborhoodLife();
  for (let frame=0;frame<30000;frame++) {
    const z=frame*.36;
    life.update(.02,z);
    if(frame%37)continue;
    for(const collection of [life.pedestrians,life.parkedCars]) {
      for(const a of collection) for(const b of collection) {
        if(a.id>=b.id || a.side!==b.side)continue;
        const gap=collection===life.pedestrians?1.4:PARKED_CAR.halfLength*2+.5;
        assert.ok(Math.abs(a.z-b.z)>=gap,`overlap at ${z}`);
      }
    }
  }
  life.reset();life.update(0,0);
  assert.equal(life.pedestrians.length,10);
  assert.equal(life.parkedCars.length,8);
  assert.ok(life.pedestrians.every(p=>Math.abs(p.z)<150));
});

test('pause and reduced motion freeze ambient movement without hiding neighbors', () => {
  const life=new NeighborhoodLife();life.update(.1,0);
  const before=structuredClone(life);
  life.update(.1,0,{active:false});
  life.update(.1,0,{motion:false});
  assert.deepEqual({...life},before);
});

test('the dog walker reserves the dog nose clearance when catching a slower neighbor', () => {
  const life = new NeighborhoodLife();
  const owner = life.pedestrians.find(person => person.hasDog);
  const leader = life.pedestrians.find(person => person.side === owner.side && person !== owner);
  owner.z = 10;
  owner.desiredSpeed = 1.2;
  leader.z = 6.8;
  leader.desiredSpeed = .15;
  for (let i = 0; i < 600; i++) {
    life.update(.1, 0);
    assert.ok(Math.abs(life.dog.z - leader.z) >= DOG.halfLength + PEDESTRIAN.halfLength + PEDESTRIAN.gap);
    assert.ok(Math.abs(life.dog.z - owner.z) >= DOG.halfLength + PEDESTRIAN.halfLength);
  }
  assert.ok(owner.speed <= leader.desiredSpeed + .001);
});
