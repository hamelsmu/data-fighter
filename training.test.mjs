import assert from 'node:assert/strict';
import test from 'node:test';
import {createMatch, stepMatch} from './engine.mjs';
import {trainingFeedback, trainingInput} from './training.mjs';

test('training keeps hit responses and recovery while refilling gauges and restoring dummy health between attempts', () => {
  const m=createMatch('hamel','shreya',{training:true,roundSeconds:1});
  assert.equal(m.phase,'fight');
  assert.deepEqual(m.fighters.map(f=>f.meter),[100,100]);
  m.fighters[0].lastHit=0;
  m.fighters[1].hp=1;
  for(let i=0;!m.events.some(e=>e.type==='hit') && i<50;i++)stepMatch(m,{light:i===0},trainingInput('idle'));
  assert.equal(m.events.some(e=>e.type==='hit' && !e.knockout),true);
  assert.equal(m.fighters[1].stun>0,true);
  assert.equal(m.fighters[1].hp,0);
  assert.equal(m.events.some(e=>e.type==='launch'),false,'a jab keeps its usual hit reaction at zero training health');
  assert.deepEqual(m.wins,[0,0]);
  for(let i=0;i<200;i++)stepMatch(m);
  assert.equal(m.phase,'fight');
  assert.equal(m.fighters[1].hp,100);
  assert.deepEqual(trainingInput('crouch'),{guard:true,crouch:true});
});

test('training health stays on screen through a rooftop launch and its landing', () => {
  const m=createMatch('hamel','shreya',{training:true});
  const [player,dummy]=m.fighters;
  let damage=0, lastHit=-Infinity, spiked=false, landed=false, recovered=false;
  const milestones=[];
  for(let t=0;t<280;t++){
    const chase=t>=12 && !spiked;
    const inReach=m.stageLevel===1 && player.vy<dummy.vy && dummy.vy<0 &&
      Math.abs(player.y-dummy.y)<180 && Math.abs(player.x-dummy.x)<145;
    stepMatch(m,{crouch:t===0,right:t===0 || chase,jump:chase,
      light:t===38,heavy:t===0 || chase && inReach},{heavy:t===6});
    for(const e of m.events){
      if(e.type==='hit' && e.side===0){damage+=e.damage;lastHit=m.tick;}
      if(e.type==='hit' && e.kind==='jab')assert.equal(trainingFeedback(e,m),'Air Jab · Keep holding up-forward');
      if(e.type==='roofBreak')assert.equal(trainingFeedback(e,m),'Roof break · Heavy when you catch up');
      if(e.type==='spike')spiked=true;
      if(e.type==='land')landed=true;
      if(['launch','boost','roofBreak','spike','bounce','land'].includes(e.type))milestones.push(e.type);
    }
    if(!damage)continue;
    if(!landed || dummy.stun || m.tick-lastHit<=90)assert.equal(dummy.hp,dummy.maxHp-damage);
    else if(dummy.hp===dummy.maxHp)recovered=true;
  }
  assert.deepEqual(milestones,['launch','boost','roofBreak','spike','bounce','land']);
  assert.equal(m.stageLevel,1);
  assert.ok(recovered);
});

test('training keeps all chip damage from a guarded super visible until its recovery delay', () => {
  const m=createMatch('shreya','hamel',{training:true});
  const blocked=[];
  while(m.tick<131){
    stepMatch(m,{super:m.tick===0},trainingInput('stand'));
    if(m.events.some(e=>e.type==='block'))blocked.push(m.fighters[1].hp);
  }
  assert.deepEqual(blocked,[99,98,97]);
  while(m.tick<170)stepMatch(m,{},trainingInput('stand'));
  assert.equal(m.fighters[1].hp,100);
});

test('repeat Heavy walks into range, hits on successive attempts, and can be counter-launched', () => {
  const m=createMatch('hamel','shreya',{training:true});
  m.fighters[1].x+=150;
  const swings=[],feedback=[];
  for(let t=0;t<370;t++){
    const counter=t===354;
    stepMatch(m,counter?{crouch:true,right:true,heavy:true}:{guard:true},trainingInput('heavy',m));
    for(const e of m.events){
      if(e.side===1 && e.type==='block')swings.push(e.name);
      if(e.side===0 && e.type==='hit')feedback.push(trainingFeedback(e,m));
    }
  }
  assert.deepEqual(swings,['Heavy Strike','Heavy Strike']);
  while(m.tick<418)stepMatch(m,{},trainingInput('heavy',m));
  assert.equal(m.stageLevel,0);
  assert.deepEqual(feedback,['High launch · Hold up-forward. Jab as you catch up']);
});

test('repeat Flashcards lets Hamel reflect a real shot and both fighters recover after contact', () => {
  const m=createMatch('hamel','chris',{training:true});
  const events=[];
  for(let t=0;t<355;t++){
    stepMatch(m,{s2:t===210},trainingInput('s1',m));
    events.push(...m.events);
    if(t===105)assert.ok(m.fighters[0].hp<100);
    if(t===190)assert.equal(m.fighters[0].hp,100);
    if(t===250)assert.ok(m.fighters[1].hp<100);
  }
  assert.equal(events.filter(e=>e.type==='intercept'&&e.side===0).length,1);
  assert.equal(trainingFeedback(events.find(e=>e.type==='hit'&&e.side===0),m),'Returned Flashcards · 9 damage');
  assert.deepEqual(m.fighters.map(f=>f.hp),[100,100]);
});
