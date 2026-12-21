'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const map=require('../Web/seat-map');
const seat={x:22.1,y:70,w:1.8,h:3.6,state:'free',id:'4126',name:'NF2A001'};
const choices=[{name:seat.name,id:seat.id}];
const layout=(geometry,items=choices)=>map.points({geometry,choices:items});
test('official percentages and seat numbers retained without changing IDs',()=>{
  const [p]=layout([seat]);
  assert.equal(p.state,'free');assert.equal(p.short,'001');
  assert.equal(p.x,22.1);assert.equal(p.y,70);
  assert.equal(p.name,'NF2A001');
});
test('occupied and repair seats, duplicate numbers, stale IDs and missing matches are inert',()=>{
  for(const status of ['unknown','unavailable','repair'])assert.notEqual(layout([{...seat,state:status}])[0].state,'free');
  for(const items of [[],[...choices,...choices],[{...choices[0],id:'456'}],[{...choices[0],name:'NF2A002'}]]){
    assert.equal(layout([seat],items)[0].state,'unavailable');
  }
  assert.ok(layout([seat,seat]).every(p=>p.state==='unavailable'));
  assert.deepEqual(map.points({closed:true,geometry:[seat],choices}),[]);
});
test('invalid map rectangles are excluded without dropping valid seats',()=>{
  const invalid=[null,{x:-1},{y:101},{w:0},{h:-1},{x:Infinity},{x:'20'},{x:99},{w:60},{y:98}];
  const list=layout([seat,...invalid.map(value=>value?{...seat,name:'invalid',...value}:null)]);
  assert.equal(list.length,1);assert.equal(list[0].state,'free');
});
test('late responses cannot populate another area or another date',()=>{
  const section='45',date='2026-12-20';
  const ticket=map.start(section,date);
  assert.ok(map.matches({section,date,ticket}));
  assert.ok(!map.matches({section,date:'2026-12-21',ticket}));
  assert.ok(!map.matches({section:'46',date,ticket}));
  map.start(section,date);
  assert.ok(!map.matches({section,date,ticket}));
  map.clear();assert.ok(!map.matches({section,date,ticket}));
});
