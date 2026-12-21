'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const C=require('../Web/model'),S=require('../Web/sync'),read=require('../Sources/reader');
test('One explicit enrollment includes the two library systems, Learn, INFO and the student calendar',()=>{
  const db=C.fresh(), now=Date.now();
  db.sync.file={time:now};db.sync.learn={time:now};
  S.enroll(db);
  const plans=S.due(db,30,true,now,'enabled');
  assert.deepEqual(plans.map(p=>p.source),['learn','info','seats','rooms','registrar']);
  assert.ok(plans[2].unified&&plans[3].unified);
  assert.ok(plans[4].learnCalendar&&!plans[4].vpn);
  assert.ok(plans[4].ranges.length&&plans[4].ranges.length<=10);
  S.logout(db);assert.deepEqual(S.due(db,30,true),[]);
});
test('Seat and room renewals are opt-in; earlier calendar preference survives enrollment',()=>{
  const db=C.fresh(),now=Date.now();
  db.sync={seats:{time:10,needsLogin:true},registrar:{time:now,role:'bks',learnCalendar:false,vpn:true}};
  assert.equal(S.due(db,30,false,now,'enabled').length,0);
  S.enroll(db);
  assert.ok(!db.sync.registrar.learnCalendar&&db.sync.registrar.vpn);
  for(const key of ['seats','rooms']){
    C.merge(db,{source:key,bookings:[{id:key,location:'样例',start:now}]});
    S.failed(db,key,true,now);
    assert.ok(db.sync[key].unified);
  }
  const next=S.due(db,30,false,now+3600000,'enabled');
  assert.equal(next.filter(p=>p.unified).length,2);
  C.merge(db,{source:'rooms',bookings:[]});
  assert.deepEqual(db.bookings.map(b=>b.source),['seats']);
});
function mock(rows,account={code:0,data:{accNo:12345}}){
  global.location={hostname:'cab.lib.tsinghua.edu.cn',pathname:'/',protocol:'https:',origin:'https://cab.lib.tsinghua.edu.cn'};
  const seen=[];
  global.fetch=async(url,options)=>{
    const u=new URL(url);seen.push(u.pathname);
    assert.equal(u.origin,location.origin);assert.equal(options.credentials,'same-origin');
    assert.equal(options.method||'GET','GET');assert.equal(options.redirect,'error');
    if(u.pathname==='/ic-web/auth/userInfo')return Response.json(account);
    assert.equal(u.pathname,'/ic-web/reserve/resvInfo');
    assert.equal(u.searchParams.get('beginDate'),C.date(Date.now()));
    assert.equal(u.searchParams.get('endDate'),C.add(C.date(Date.now()),6));
    return Response.json({code:0,data:rows});
  };
  return seen;
}
test('Room sync keeps only the requested date, time and location, never members or cancellation keys',async()=>{
  const start=Date.now(),end=start+60000;
  const calls=mock([{resvBeginTime:start,resvEndTime:end,resvDevInfoList:[{devName:'北馆 312'}],uuid:'private',resvMemberInfoList:[{name:'private'}]}]);
  const r=await read('rooms');
  assert.equal(r.source,'rooms');assert.equal(calls.length,2);
  assert.equal(r.bookings[0].location,'北馆 312');assert.equal(r.bookings[0].end,end);
  assert.ok(!JSON.stringify(r).includes('private'));
  mock([]);assert.deepEqual((await read('rooms')).bookings,[]);
});
test('Signed out, invalid response, wrong origin and malformed times cannot clear the last room records',async()=>{
  const calls=mock([],{code:401,message:'未登录'});
  await assert.rejects(read('rooms'),e=>!!e.requiresLogin);assert.equal(calls.length,1);
  mock([{}]);await assert.rejects(read('rooms'));
  mock({});await assert.rejects(read('rooms'));
  global.location.hostname='example.org';await assert.rejects(read('rooms'));
});
test('Seat bookings use the visible column titles with or without a leading row number',async()=>{
  for(const offset of [false,true]){
    const cells=items=>items.map(innerText=>({innerText}));
    const header=cells([...(offset?['序号']:[]),'预约号','预约空间','开始时间','结束时间','当前状态','预约目的','操作']);
    const row={cells:cells([...(offset?['1']:[]),'0212','测试区','2026-12-21 10:00:00','2026-12-21 15:20:00','使用中','','查看']),querySelector:()=>null};
    global.location=new URL('https://seat.lib.tsinghua.edu.cn/user/index/book');
    global.document={querySelectorAll:()=>[{tHead:{rows:[{cells:header}]},querySelector:()=>({innerText:'预约空间'}),querySelectorAll:()=>[row]}]};
    const result=await read('seats');
    assert.equal(result.bookings[0].id,'seat:0212');assert.equal(result.bookings[0].status,'使用中');
    assert.equal(C.clock(result.bookings[0].start),'10:00');assert.equal(C.clock(result.bookings[0].end),'15:20');
    assert.equal(result.bookings[0].location,'测试区');
  }
});
