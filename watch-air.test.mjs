import assert from 'node:assert/strict';
import test from 'node:test';
import {createMatch,cpuInput,stepMatch,WORLD} from './engine.mjs';

test('Expert chooses the chase, ascending jab, second pursuit and rooftop spike from either seat',()=>{
  for(const side of [0,1]){
    const m=createMatch(...(side?['bryan','hamel']:['hamel','bryan']),{seed:1786,introFrames:0});
    const fighter=m.fighters[side],foe=m.fighters[1-side];
    const toward=side?'left':'right', back=side?'right':'left';
    const step=(a,d)=>stepMatch(m,...(side?[d,a]:[a,d]));
    for(let i=0;i<40 && Math.abs(fighter.x-foe.x)>96;i++)step({[toward]:true},{[back]:true});
    assert.ok(Math.abs(fighter.x-foe.x)<=96);

    const events=[];
    const check=(keys,label)=>{
      // A fresh decision against the recorded observations. It never drives the replay.
      assert.deepEqual(cpuInput(structuredClone(m),side,'hard'),{[toward]:true,...keys},label);
    };
    let launched;
    for(let tick=0;tick<110;tick++){
      const frame=launched===undefined?-1:tick-launched;
      if(frame===15){
        assert.ok(foe.flight?.sky && fighter.y===WORLD.floor);
        check({jump:true},'pursue the rising counterhit');
      }
      if(frame===29){
        assert.ok(fighter.y<WORLD.floor && fighter.vy<0 && foe.vy<0 && !fighter.action);
        check({light:true},'jab on the ascent');
      }
      if(frame===54){
        assert.ok(foe.flight?.pursuitAt && !fighter.action);
        check({jump:true},'rejoin the boosted defender');
      }
      if(frame===76){
        assert.ok(m.stageLevel===1 && fighter.y<WORLD.floor && !fighter.action);
        check({jump:true,heavy:true},'spike at roof height');
      }
      step({[toward]:tick===0 || frame>0,crouch:tick===0,heavy:tick===0 || frame===76,
        jump:frame>=15&&frame<=29 || frame>=54,light:frame===29},{heavy:tick===6});
      for(const e of m.events){
        if(e.side!==1-side)continue;
        if(e.type==='launch')launched=tick;
        if(['launch','boost','roofBreak','spike'].includes(e.type))events.push(e.type);
      }
    }
    assert.deepEqual(events,['launch','boost','roofBreak','spike']);
  }
});
