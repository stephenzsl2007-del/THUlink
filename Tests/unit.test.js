'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const C=require('../Web/model');
const I=require('../Web/calendar');
const readSchool=require('../Sources/reader');
test('Beijing time, weekdays and weekend semester start',()=>{
  assert.equal(C.date(Date.parse('2026-12-31T16:00:00Z')),'2027-01-01');
  assert.equal(C.monday('2026-12-20'),'2026-12-14');
  assert.equal(C.week('2026-09-14','2026-09-12'),1);
  assert.equal(C.week('2026-09-13','2026-09-12'),0);
  assert.equal(C.week('2026-10-05','2026-09-12'),4);
});
test('Week rules, periods and locations',()=>{
  const a=C.parseMeeting('星期六第1节(9,11周)，六教6A414');
  assert.equal(a.index,5);
  assert.deepEqual(a.weeks,[9,11]);
  assert.deepEqual(C.parseMeeting('Section 1 of Sat (Week 9,11 ), 六教6A414'),a);
  assert.deepEqual(C.parseMeeting('星期二第3节（第1-3周），三教').weeks,[1,2,3]);
  assert.equal(C.parseMeeting('星期三第2节(双周)，东主楼').weeks[0],2);
  assert.equal(C.parseMeeting('尚未安排'),null);
});
test('Calendar with weekly repeats, folded line, EXDATE and VTODO',()=>{
  const ics='BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:one\r\nSUMMARY:离散\r\n 数学\r\nDTSTART;TZID=Asia/Shanghai:20260914T080000\r\nDTEND;TZID=Asia/Shanghai:20260914T093500\r\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4\r\nEXDATE:20260916T080000\r\nLOCATION:六教\\,A座\r\nEND:VEVENT\r\nBEGIN:VTODO\r\nSUMMARY:作业\r\nDUE:20260919T155900Z\r\nEND:VTODO\r\nEND:VCALENDAR';
  const p=I.parse(ics);
  assert.equal(p.tasks.length,1);
  assert.equal(C.clock(p.tasks[0].due),'23:59');
  assert.equal(p.events[0].title,'离散数学');
  assert.equal(p.events[0].location,'六教,A座');
  assert.deepEqual(p.events.map(e=>C.date(e.start)),['2026-09-14','2026-09-21','2026-09-23']);
  const db=C.fresh();C.merge(db,p);C.merge(db,p);
  assert.equal(db.events.length,3);
  const out=I.parse(I.encode(db.events,db.tasks));
  assert.equal(out.events.length,4);assert.equal(out.events[0].start,db.events[0].start);
  assert.equal(out.events.at(-1).start,p.tasks[0].due);
  assert.throws(()=>I.parse('invalid'));
});
test('Moved meeting and skipped unsafe timezone conversions',()=>{
  const p=I.parse('BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:move\nSUMMARY:实验\nDTSTART:20260915T100000\nRRULE:FREQ=WEEKLY;COUNT=2\nEND:VEVENT\nBEGIN:VEVENT\nUID:move\nSUMMARY:实验调整\nRECURRENCE-ID:20260922T100000\nDTSTART:20260923T090000\nEND:VEVENT\nBEGIN:VEVENT\nSUMMARY:Other\nDTSTART;TZID=America/New_York:20260916T110000\nEND:VEVENT\nEND:VCALENDAR');
  assert.equal(p.events.length,2);
  assert.equal(C.date(p.events[1].start),'2026-09-23');
  assert.match(p.warning,/跳过 1/);
});
test('Greeting follows the latest successful Learn profile and clears on logout',()=>{
  const sync=require('../Web/sync'),db=C.fresh();
  const update=studentName=>C.merge(db,{source:'learn',term:{name:'test'},studentName});
  update("  Zoë   O'Neil  ");
  sync.failed(db,'learn',false);
  assert.equal(db.sync.learn.studentName,"Zoë O'Neil");
  for(const invalid of [undefined,'登录','20261234','<img>','a@b','A'.repeat(81)]){
    update(invalid);
    assert.equal(db.sync.learn.studentName,undefined);
  }
  update('阿依·木');
  assert.equal(db.sync.learn.studentName,'阿依·木');
  sync.logout(db);
  assert.equal(db.sync.learn.studentName,undefined);
});
function site(hostname,pathname){
  global.location={hostname,pathname,protocol:'https:',origin:'https://'+hostname};
  global.document={
    querySelector:s=>s==='a.user-log'?{textContent:'  林知夏  '}:{content:'example'},createElement:()=>({
      set innerHTML(s){this.content={textContent:s.replace(/<[^>]+>/g,''),querySelectorAll:()=>[]}}
    })
  };
}
test('Student feeds, missed requests, actual calendar taking precedence, and campus news',async()=>{
  const db=C.fresh();
  site('learn.tsinghua.edu.cn','/f/wlxt/index/course/student/');
  let partial=false;
  const list=aaData=>({result:'success',object:{aaData}});
  global.fetch=async(url,options)=>{
    let u=new URL(url);
    assert.equal(u.origin,location.origin);assert.equal(options.mode,'same-origin');
    assert.equal(u.searchParams.get('_csrf'),'example');
    let route=u.pathname.split('/').pop();
    const obj=({
      getCurrentAndNextSemester:{result:{id:'2026-2027-1',kssj:'2026-09-12',jssj:'2027-01-01'}},
      zh:{message:'success',resultList:[{kcm:'数学',wlkcid:'c'}]},
      detail:options.method==='POST'?{result:'success',msg:'<p>计算</p>'}:['星期一第1节(单周)，三教'],
      zyListWj:list([{xszyid:'h',zyid:'z',bt:'一',jzsj:'2035-10-10 08:30:00'}]),
      zyListYjwg:list([{xszyid:'h2',bt:'二',jzsj:'2026-10-01 10:00'}]),
      zyListYpg:list([{xszyid:'h3',bt:'三',jzsj:1791000000000}]),
      pageListXsbyWgq:list([{ggid:'a',bt:'调整',ggnr:Buffer.from('<p>周二</p>').toString('base64'),fbsjStr:'2026-09-14 09:30:00'}])
    })[route];
    if(partial&&['zyListWj','pageListXsbyWgq','detail'].includes(route))throw Error('offline');
    return Response.json(obj);
  };
  const data=await readSchool('learn');
  assert.equal(data.tasks.length,3);
  assert.equal(data.tasks.find(t=>t.state==='todo').text,'计算');
  assert.equal(data.notes[0].text,'周二');
  assert.ok(!JSON.stringify(data).includes('_csrf'));
  C.merge(db,data);
  assert.equal(data.studentName,'林知夏');
  assert.equal(C.restore(JSON.parse(JSON.stringify(db))).sync.learn.studentName,'林知夏');
  assert.equal(C.date(C.agenda(db)[0].start),'2026-09-14');
  partial=true;
  const p=await readSchool('learn');assert.ok(p.warning);C.merge(db,p);
  assert.equal(db.tasks.length,3);assert.equal(db.notes.length,1);
  assert.ok(C.agenda(db).length>0);
  site('zhjw.cic.tsinghua.edu.cn','/jxmh.do');
  global.fetch=async url=>{
    assert.ok(url.includes('yjs_jxrl_all'));
    return new Response('m([{"nr":"数学","dd":"四教","nq":"2026-09-15","fl":"课表","kssj":"08：00","jssj":"08:45"},{"nr":"数学","dd":"四教","nq":"2026-09-15","fl":"课表","kssj":"08:50","jssj":"09:35"}]);');
  };
  const r=await readSchool('registrar','yjs',[['2026-09-14','2026-09-20']]);C.merge(db,r);
  const a=C.agenda(db);
  assert.equal(C.date(a[0].start),'2026-09-15');assert.equal(C.clock(a[0].end),'09:35');
  assert.equal(a[1].academic,'调课');assert.equal(C.date(a[1].start),'2026-09-20');
  assert.equal(C.date(a.filter(e=>!e.academic)[1].start),'2026-09-28');
  global.fetch=async()=>new Response('m([])');
  await assert.rejects(readSchool('registrar','yjs',[['2026-09-14','2026-09-20']]));
  site('info.tsinghua.edu.cn','/f/info/gxfw_fg/common/index');
  global.fetch=async url=>Response.json({object:url.includes('template/detail')?{xxDto:{nr:'<p>教务处</p>'}}:{dataList:[{xxid:'n',bt:'选课',url:'https://example.org/',time:'2026-10-12'}]}});
  const result=await readSchool('info');assert.equal(result.notes[0].text,'教务处');
  assert.ok(result.notes[0].href.startsWith(location.origin+'/'));
  site('id.tsinghua.edu.cn','/login');
  await assert.rejects(readSchool('learn'));
  await assert.rejects(readSchool('info'));
  await assert.rejects(readSchool('registrar'));
});
const S=require('../Web/sync');
test('Automatic refresh: schedules each connected school independently, never local imports',()=>{
 const db=C.fresh(), now=C.at('2026-12-20','11:00');
 db.sync={learn:{time:now-1800000},info:{time:now-1000},file:{time:0},registrar:{time:now-3600000,vpn:false}};
 db.role='yjs';
 const plans=S.due(db,30,false,now);
 assert.deepEqual(plans.map(p=>p.source),['learn','registrar']);
 assert.equal(plans[1].vpn,false);
 assert.equal(plans[1].role,'yjs');
 assert.equal(plans[1].ranges.length,6);
 assert.equal(S.next(db,30),now-1800000);
 assert.deepEqual(S.due(db,0,false,now),[]);
 assert.equal(S.due(db,0,true,now).length,3);
});
test('Expired login pauses that source, network errors wait, successful refresh resumes, logout disconnects',()=>{
 const db=C.fresh(), now=C.at('2026-12-20','11:00');
 db.sync={info:{time:5},learn:{time:10}};
 db.notes=[{id:'n',title:'保留原通知',source:'info'}];
 S.failed(db,'info',true,now);
 S.failed(db,'learn',false,now);
 assert.equal(db.sync.info.time,5);
 assert.equal(db.notes[0].title,'保留原通知');
 assert.equal(S.due(db,15,false,now+60000).length,0);
 assert.deepEqual(S.due(db,15,false,now+900000).map(p=>p.source),['learn']);
 C.merge(db,{source:'info',notes:[{id:'n2',title:'新通知'}]});
 assert.ok(!db.sync.info.needsLogin);
 assert.equal(db.notes[0].title,'新通知');
 S.logout(db);
 assert.deepEqual(S.due(db,30,true),[]);
 assert.equal(db.notes.length,1);
});
test('Actual calendar keeps the selected transport, role, and active window during resync',()=>{
 const db=C.fresh(), dates=[['2026-12-14','2027-01-03']];
 C.merge(db,{source:'registrar',role:'bks',events:[],ranges:dates,requestedRanges:dates,vpn:false});
 const [job]=S.due(db,30,true,C.at('2026-12-20'));
 assert.deepEqual(job,{source:'registrar',role:'bks',ranges:dates,vpn:false});
 assert.notDeepEqual(S.due(db,30,true,C.at('2027-02-01'))[0].ranges,dates);
});
