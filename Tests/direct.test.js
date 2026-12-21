'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const execute=require('../Sources/direct');
const site='https://cab.lib.tsinghua.edu.cn/';
const date=new Date(Date.now()+32*3600000).toISOString().slice(0,10);
const when=time=>Date.parse(date+'T'+time+':00+08:00');
const selected={kind:'12',room:'8',date,from:'09:00',end:'10:00',area:'北馆',name:'N331',reviewed:true};
const room={devId:8,kindId:12,devName:'N331',labName:'北馆',minUser:1,maxUser:1,
  openStart:'08:00:00',openEnd:'21:30:00',resvRule:{minResvTime:60,maxResvTime:180},resvInfo:[]};
const record={uuid:'order-1',logonName:'student',resvMemberInfoList:[{trueName:'example'}],
  resvDevInfoList:[{devName:'N331',kindName:'单人研读间'}],resvBeginTime:when('09:00'),resvEndTime:when('10:00')};
const cancellation={uuid:record.uuid,name:'N331',start:record.resvBeginTime,end:record.resvEndTime,reviewed:true};
function setup({available=[room],orders=[record],reply,profile={accNo:42,pid:'student'}}={}){
  global.location=new URL(site);
  const posts=[],reads=[];
  global.fetch=async(url,opts)=>{
    const u=new URL(url);
    assert.equal(u.origin,location.origin);
    assert.equal(opts.mode,'same-origin');
    assert.equal(opts.redirect,'error');
    assert.equal(opts.credentials,'same-origin');
    const route=u.pathname.replace('/ic-web/','');
    if(opts.method==='POST'){
      posts.push({route,body:JSON.parse(opts.body)});
      if(reply)return reply();
      return Response.json({code:0,data:true});
    }
    assert.equal(opts.method,'GET');
    reads.push(route);
    if(route==='reserve'){
      assert.equal(u.searchParams.get('resvDates'),date.replaceAll('-',''));
      assert.equal(u.searchParams.get('kindIds'),selected.kind);
    }
    const data={'auth/userInfo':profile,'roomDevice/roomInfos':[
      {kindName:'单人研读间',kindId:12},{kindName:'团体研讨间',kindId:13}
    ],reserve:available,'reserve/resvInfo':orders}[route];
    return Response.json({code:0,data});
  };
  return {posts,reads};
}
test('no requests before explicit review or to a different host',async()=>{
  const {posts,reads}=setup();
  for(const op of ['submit','seat','seatCancel','roomBook','roomCancel']){
    assert.equal((await execute(op,{...selected,reviewed:false})).code,'blocked');
  }
  global.location=new URL('https://example.invalid/');
  assert.equal((await execute('roomBook',selected)).code,'login');
  assert.deepEqual([reads,posts],[[],[]]);
});
test('single rooms only, no identity fields from occupied slots',async()=>{
  const occupied={startTime:date+' 10:00:00',endTime:date+' 11:00:00',trueName:'other',logonName:'otherId'};
  const {posts}=setup({available:[{...room,resvInfo:[occupied]},{...room,maxUser:2},{...room,kindName:'论文间'}]});
  assert.deepEqual((await execute('roomList',{})).kinds,[{id:'12',name:'单人研读间'}]);
  const {choices}=await execute('roomDay',selected);
  assert.equal(choices.length,1);
  assert.deepEqual(choices[0].busy,[{start:when('10:00'),end:when('11:00')}]);
  assert.ok(!JSON.stringify(choices).includes('other'));
  assert.equal((await execute('roomBook',selected)).code,'booked');
  assert.equal(posts.length,1);
  assert.deepEqual(posts[0].body.resvDev,[8]);
  assert.deepEqual(posts[0].body.resvMember,[42]);
  assert.equal(posts[0].body.resvBeginTime,date+' 09:00');
});
test('changed, malformed, occupied and group resources never generate a booking',async()=>{
  for(const change of [{kindId:11},{maxUser:3},{devName:'不同房间'},{openEnd:'09:59'},{resvInfo:null},
    {resvInfo:[{startTime:when('09:30'),endTime:when('10:45')}]},
    {resvInfo:[{startTime:'unknown',endTime:when('10:45')}]}]){
    const {posts}=setup({available:[{...room,...change}]});
    assert.equal((await execute('roomBook',selected)).code,'changed');
    assert.equal(posts.length,0);
  }
  const {posts}=setup();
  for(const change of [{from:'07:45'},{end:'09:30'},{end:'15:00'},{date:'2099-01-01'}]){
    assert.ok(['changed','blocked'].includes((await execute('roomBook',{...selected,...change})).code));
  }
  assert.equal(posts.length,0);
});
test('lost or malformed reply never replays a booking',async()=>{
  for(const reply of [()=>{throw Error('offline')},()=>new Response(''),()=>Response.json({})]){
    const {posts}=setup({reply});
    assert.equal((await execute('roomBook',selected)).code,'unknown');
    assert.equal(posts.length,1);
  }
  for(const reply of [()=>Response.json({code:0,data:false}),()=>Response.json({code:123,message:'时间冲突'})]){
    const {posts}=setup({reply});
    assert.equal((await execute('roomBook',selected)).code,'rejected');
    assert.equal(posts.length,1);
  }
});
test('expired login, extra verification and no false success',async()=>{
  const check=setup({profile:null});
  assert.equal((await execute('roomBook',selected)).code,'login');
  assert.equal(check.posts.length,0);
  const {posts}=setup({reply:()=>Response.json({code:100,message:'需要验证码'})});
  assert.equal((await execute('roomBook',selected)).code,'verify');
  assert.equal(posts.length,1);
});
test('cancel checks current ownership, room, time and membership before one write',async()=>{
  for(const change of [{logonName:'someone'},{resvMemberInfoList:[{},{}]},{resvBeginTime:when('08:45')},
    {resvDevInfoList:[{devName:'N331',kindName:'团体研讨间'}]},{resvMemberInfoList:undefined}]){
    const {posts}=setup({orders:[{...record,...change}]});
    assert.equal((await execute('roomCancel',cancellation)).code,'changed');
    assert.equal(posts.length,0);
  }
  const {posts}=setup();
  const list=await execute('roomRecords',{});
  assert.equal(list.records.length,1);
  assert.ok(!JSON.stringify(list).includes('example'));
  assert.equal((await execute('roomCancel',cancellation)).code,'cancelled');
  assert.deepEqual(posts,[{route:'reserve/delete',body:{uuid:'order-1'}}]);
});
