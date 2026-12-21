'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {randomUUID}=require('node:crypto');
const ClassroomWeeks=require('../Web/classroom-weeks');
const grid=(week=15)=>({week,weeks:[15,16,17,18],wholeWeek:true,dates:['12.21','12.22','12.23','12.24','12.25','12.26','12.27'],
  rows:[{name:'6A',building:'六教',states:Array(42).fill('空')},{name:'3A',building:'三教',states:Array(42).fill('课')}]});
test('Classroom snapshots keep real query times, expire and isolate identities and routes',()=>{
  const c=new ClassroomWeeks();
  c.put('A',grid(),true,0);
  c.put('A',grid(16),false,1000);
  assert.equal(c.get('A',null,179999).grid.week,15);
  assert.equal(c.get('A',null,180000).fresh,false);
  assert.equal(c.get('A',16,180000).fresh,true);
  assert.equal(c.get('A',null,1800000),undefined);
  assert.equal(c.get('A',16,1800000).at,1000);
  assert.equal(c.get('vpn',16,1800000),undefined);
  assert.equal(c.get('A',16,1800000),undefined);
  c.put('B',grid(),true,200);
  assert.equal(c.get('B',15,199),undefined);
});
test('Only three complete weeks can be reused, never partial grids or a personal report',()=>{
  const c=new ClassroomWeeks();
  c.put('A',{rows:[{grade:'A'}]},true);
  c.put('A',{...grid(),dates:[]},true);
  c.put('A',{...grid(),rows:[{states:['空']}]},true);
  assert.equal(c.get('A'),undefined);
  for(const week of [15,16,17,18])c.put('A',grid(week),week===15);
  assert.equal(c.get('A',15),undefined);
  assert.equal(c.get('A',16).grid.week,16);
  c.clear();
  assert.equal(c.get('A',16),undefined);
});

// Run the shipped dashboard in a local, clock-controlled fixture. Every
// native request is captured here so the tests can assert actual round trips.
function setup(){
  const calls=[],listeners={},body={};
  let now=1000;
  const env={Date:{now:()=>now},crypto:{randomUUID},active:'services',sample:false,
    ongoing:'',resetting:false,db:{role:'bks',sync:{info:{time:100}}},options:{remember:true,minutes:30,login:'enabled'},
    document:{addEventListener:(event,fn)=>listeners[event]=fn},$:()=>body,
    render(){},close(){},time:String,btn:()=>'',icon:()=>'',esc:String,today:()=>'2026-12-21',
    post:(action,key,params)=>calls.push({action,key,...params}),
    SyncPlan:{connected:()=>['info']},beginSync:()=>{throw Error('Unsolicited login')}};
  const source=['classroom-weeks','desk'].map(f=>fs.readFileSync(require.resolve('../Web/'+f+'.js'),'utf8')).join('\n');
  vm.runInNewContext(source+'\nthis.desk=ServiceDesk;',env);
  const desk=env.desk,queries=()=>calls.filter(c=>c.action==='hall');
  return {env,desk,body,queries,advance:ms=>now+=ms,
    open:()=>desk.open({view:'query',key:'classrooms',title:'空闲教室'}),
    change:(id,value)=>listeners.change({target:{id,value}}),
    reply:(result,call=queries().at(-1))=>desk.receive({...call,result})};
}
test('Preload, double open and a return in flight share the same school request',()=>{
  const {desk,queries,open,reply,body}=setup();
  desk.prepareRooms();desk.prepareRooms();
  assert.equal(queries().length,1);
  desk.progress({...queries()[0],stage:'search'});
  open();desk.back();open();
  assert.match(body.innerHTML,/正在查询教室安排/);
  reply(grid());desk.back();open();
  assert.equal(queries().length,1);
  assert.equal(desk.current().data.week,15);
  assert.equal(desk.current().busy,false);
  desk.clear();open();
  assert.equal(queries().length,2);
});
test('Completed preload is usable and a background challenge never starts renewal',()=>{
  const {desk,queries,open,reply,env}=setup();
  env.db.sync.info.needsLogin=true;desk.prepareRooms();
  env.db.sync.info.needsLogin=false;env.options.minutes=0;desk.prepareRooms();
  assert.equal(queries().length,0);
  env.options.minutes=30;desk.prepareRooms();reply({issue:'login'});
  assert.equal(queries().length,1);
  desk.clear();desk.prepareRooms();reply(grid());open();
  assert.equal(queries().length,2);
  assert.equal(desk.current().data.week,15);
});
test('Fresh week switches are local, stale refresh keeps filters, failures retain last good week',()=>{
  const {desk,open,reply,queries,change,advance,body}=setup();
  open();reply(grid());change('deskWeek',16);reply(grid(16));
  change('deskWeek',15);change('deskWeek',16);
  assert.equal(queries().length,2);
  assert.equal(desk.current().data.week,16);
  desk.back();advance(180000);open();
  assert.equal(desk.current().data.week,15);
  assert.equal(desk.current().busy,true);
  change('deskBuilding',1);change('deskSlot',2);desk.handle('deskDay','3');
  reply({issue:'timeout'});
  assert.match(body.innerHTML,/更新失败/);
  assert.match(body.innerHTML,/6A/);
  assert.equal(desk.current().at,1000);
  desk.handle('deskRead');reply(grid());
  assert.equal(desk.current().day,3);
  assert.equal(desk.current().index,1);
  assert.equal(desk.current().slot,2);
  assert.equal(desk.current().at,181000);
  desk.handle('deskRead');
  assert.equal(queries().at(-1).options.reload,1);
});
test('Wrong-week and late responses never replace the selected result, nor survive a reset',()=>{
  const {desk,open,reply,queries,change}=setup();
  open();reply(grid());change('deskWeek',16);reply(grid(17));
  assert.equal(desk.current().data.week,15);
  assert.equal(desk.current().issue,'classTable');
  const older=queries().at(-1);
  desk.clear();open();reply(grid(16),older);
  assert.equal(desk.current().data,null);
  desk.back();desk.clear();reply(grid());open();
  assert.equal(desk.current().data,null);
});
test('An active recovery can resume once at INFO readiness without waiting for notices',()=>{
  const {env,desk,open,reply,queries}=setup();
  env.ongoing='info';
  open();reply({issue:'login'});
  const id=desk.current().id;
  assert.equal(desk.current().recovering,true);
  desk.portalReady('wrong');env.options.verification='info';desk.portalReady(id);
  assert.equal(queries().length,1);
  env.options.verification='';desk.portalReady(id);desk.portalReady(id);
  assert.equal(queries().length,2);
  assert.equal(desk.current().recovering,false);
  reply({issue:'login'});desk.synced('info');
  assert.equal(queries().length,2);
  assert.equal(desk.current().busy,false);
});
