'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const readView=require('../Sources/learn-calendar'),read=require('../Sources/reader');
const C=require('../Web/model'),S=require('../Web/sync');
const route='https://learn.tsinghua.edu.cn/f/wlxt/calendar/student/view?websiteShowLanguage=zh_CN';
const windows=[['2026-11-28','2026-12-18'],['2026-12-19','2027-01-08']];
function setup(){
  global.location=new URL(route);
  global.document={querySelector:()=>({}),createElement:()=>({
    set innerHTML(s){this.content={textContent:s.replace(/<[^>]+>/g,''),querySelectorAll:()=>[]}}
  })};
}
const entry={title:'<b>实验</b>',location:'实验楼',start:'2026-12-02 08:00:00',end:'2026-12-02 09:35:00'};
const parse=pages=>read('registrar','bks',windows,null,JSON.stringify(pages));
test('Student calendar imports timed entries only, bounds dates, deduplicates and remembers its connection',async()=>{
  setup();
  const data=await parse([
    {key:'2026-11',rows:[{...entry,start:'2026-11-15 08:00:00',end:'2026-11-15 09:00:00'}]},
    {key:'2026-12',rows:[entry,entry,{...entry,title:'期末考试',start:'2026-12-23 13:30:00',end:'2026-12-23 15:30:00'}]},
    {key:'2027-01',rows:[]}
  ]);
  assert.deepEqual(data.ranges,[['2026-12-01','2026-12-18'],['2026-12-19','2026-12-31']]);
  assert.equal(data.events.length,2);assert.equal(data.events[0].title,'实验');assert.equal(data.events[1].type,'考试');
  assert.equal(C.clock(data.events[0].start),'08:00');assert.equal(C.clock(data.events[0].end),'09:35');
  const db=C.fresh();
  db.events=[{id:'previous',title:'已保存考试',source:'registrar',start:C.at('2027-01-06','15:00')}];
  C.merge(db,{...data,requestedRanges:windows,vpn:false});
  assert.equal(db.events.length,3);assert.ok(db.events.some(e=>e.id==='previous'));
  const job=S.due(db,30,true,C.at('2026-12-20'))[0];
  assert.equal(job.learnCalendar,true);assert.equal(job.vpn,false);assert.deepEqual(job.ranges,windows);
});
test('Empty or changed view and invalid times cannot wipe a timetable',async()=>{
  setup();
  await assert.rejects(parse([{key:'2026-12',rows:[]}]));
  await assert.rejects(parse([{key:'2026-12',rows:[{...entry,end:entry.start}]}]));
  location.pathname='/f/wlxt/index/course/student/';
  assert.equal(await readView(windows),null);
  await assert.rejects(parse([{key:'2026-12',rows:[entry]}]));
});
test('Month reader projects all-day notices and restores the original date',async()=>{
  setup();
  const original=new Date(2026,11,20,12);
  let active=original,loaded=false;
  function fullCalendar(key,v){
    switch(key){
      case 'getDate':return active;
      case 'getView':return {name:'month'};
      case 'gotoDate':active=v;return;
      case 'refetchEvents':loaded=true;return;
      case 'clientEvents':return loaded?[{...entry,title:'全校停课',type:'校历',start:new Date(2026,11,2),end:null,allDay:true},{...entry,privateNote:'not exported',start:new Date(2026,11,2,8),end:new Date(2026,11,2,9,35)}]:[];
    }
  }
  const jq=()=>({fullCalendar});jq.active=0;jq.fn={fullCalendar};
  global.window={jQuery:jq};
  const clock=global.setTimeout;
  try{
    global.setTimeout=cb=>queueMicrotask(cb);
    const raw=await readView(windows);
    assert.ok(!raw.includes('privateNote'));assert.equal(loaded,true);assert.equal(+active,+original);
    assert.equal(JSON.parse(raw)[1].rows.length,2);
    const result=await parse(JSON.parse(raw));
    assert.equal(result.events.length,2);
    assert.equal(result.events[0].academic,'停课');
    assert.equal(result.events[0].end-result.events[0].start,C.day);
    assert.equal(result.events[1].type,'课表');
  }finally{global.setTimeout=clock}
});
