'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const readSchool=require('../Sources/reader');
const perform=require('../Sources/actions');
const C=require('../Web/model');
const plans=require('../Web/sync');
const learn='https://learn.tsinghua.edu.cn';
const form=learn+'/f/wlxt/kczy/zy/student/tijiao?wlkcid=c1&xszyid=x1';
const root=learn+'/f/wlxt/index/course/student/';
const list=aaData=>({result:'success',object:{aaData}});
function site(href){
  global.location=new URL(href);
  global.document={
    querySelector:()=>({content:'fake-field'}),documentElement:{innerHTML:''},
    body:{append(){},innerText:''},
    createElement:()=>({set innerHTML(s){this.content={textContent:s.replace(/<[^>]+>/g,''),querySelectorAll:()=>[]}}})
  };
}
function route(input,options){
  const url=new URL(input);
  assert.equal(url.origin,location.origin);
  assert.equal(options.credentials,'same-origin');
  assert.equal(options.mode,'same-origin');
  assert.equal(options.redirect,'error');
  return url.pathname.split('/').at(-1);
}
const sample={xszyid:'x1',wlkcid:'c1',bt:'报告',zywcfs:1,zytjfs:2,jzsj:'2099-10-01 23:59:00',kssj:'2022-02-02 01:00'};
const item={title:'报告',assignment:'x1',courseId:'c1',reviewed:true,answer:'第一行 <25 & 30>\n\n第二行'};
test('Read all Learn lists without invoking actions. Preserve failed groups and replace successful empty lists',async()=>{
  site(root);
  let fail=false;
  const paths=[];
  global.fetch=async(input,options)=>{
    const path=route(input,options);paths.push(path);
    if(fail&&['kctlList','kjxxbByWlkcidAndSizeForStudent','pageListWks'].includes(path))throw Error();
    const result={
      getCurrentAndNextSemester:{result:{id:'2026',kssj:'2026-09-10',jssj:'2027-01-10'}},
      zh:{message:'success',resultList:[{kcm:'智能系统',wlkcid:'c1'}]},
      detail:['周一第1节(单周)，六教'],
      zyListWj:list([sample]),zyListYjwg:list([]),zyListYpg:list([{...sample,xszyid:'x2',scsj:'2026-10-01 12:00',cj:0}]),
      pageListXsbyWgq:list([]),
      kjxxbByWlkcidAndSizeForStudent:{result:'success',object:[{wjid:'id1',kjxxid:'k1',kjflid:11,bt:'讲义',sfqd:1,scsj:1234567890000,wjdx:'132',wjlx:'PDF',ms:'<p>第一章</p>'}]},
      pageList:{object:{rows:[{kjflid:'11',bt:'课程文件'}]}},
      kctlList:{result:'success',object:{resultsList:[{id:'d',bqid:'b&c',bt:'讨论',hfcs:12}]}},
      kcdyList:{object:{resultsList:fail?[]:[{id:'q',bt:'提问',wtnr:Buffer.from('<b>如何</b>').toString('base64')}]}},
      pageListWks:list([{wjid:'qnr',wjbt:'选择时间',wjlx:'投票',jssj:'2026-12-20 08:30'}])
    }[path];
    assert.ok(result);return Response.json(result);
  };
  const data=await readSchool('learn');
  assert.equal(data.warning,'');
  assert.equal(data.files.length,1);
  assert.deepEqual(data.files[0],{courseId:'c1',course:'智能系统',title:'讲义',folder:'课程文件',fileId:'id1',id:'file:c1:k1',important:true,time:1234567890000,ext:'PDF',size:132,text:'第一章'});
  assert.equal(data.activities.length,3);
  assert.ok(data.activities.find(a=>a.kind==='discussion').href.includes('bqid=b%26c'));
  assert.equal(data.activities.find(a=>a.kind==='question').text,'如何');
  assert.ok(data.activities.find(a=>a.kind==='survey').href.includes('wjlx=tp'));
  assert.equal(data.tasks.find(t=>t.state==='graded').score,0);
  assert.ok(!JSON.stringify(data).includes('fake-field'));
  const db=C.merge(C.fresh(),data);
  fail=true;
  const partial=await readSchool('learn');
  assert.ok(partial.warning);C.merge(db,partial);
  assert.equal(db.files[0].fileId,'id1');assert.equal(db.activities.length,2);
  assert.ok(!db.activities.some(a=>a.kind==='question'));
  assert.ok(!paths.includes('tjzy')&&!paths.includes('downloadFile'));
  C.merge(db,{source:'learn',term:{name:'new'},tasks:[],courses:[],activities:[],files:[],missing:[['c1','files']]});
  assert.equal(db.files.length,0);
});
test('Course file transfer checks permissions and starts only selected request',async()=>{
  site(root);
  let clicked=false,url;
  document.createElement=()=>({click(){clicked=true;url=new URL(this.href)},style:{},remove(){}});
  global.fetch=async(input,options)=>{
    assert.equal(route(input,options),'downloadFileBefore');
    assert.equal(new URL(input).searchParams.get('wjid'),'f1');
    return Response.json({result:'success'});
  };
  assert.equal(await perform('file',{fileId:'f1'}),'opening');
  assert.ok(clicked);assert.equal(url.pathname,'/b/wlxt/kj/wlkc_kjxxb/student/downloadFile');
  assert.equal(url.searchParams.get('wjid'),'f1');
  assert.equal(url.searchParams.get('sfgk'),'0');
  clicked=false;
  global.fetch=async()=>Response.json({result:'error'});
  assert.equal(await perform('file',{fileId:'f1'}),'unavailable');
  assert.equal(await perform('file',{fileId:'../f1'}),'wrongPage');assert.equal(clicked,false);
});
test('INFO channels, deadline validity, and graceful retention while date service is offline',async()=>{
  site('https://info.tsinghua.edu.cn/f/info/gxfw_fg/common/index');
  let fail=false;
  global.fetch=async(input,options)=>{
    const path=route(input,options);
    if(path==='list'&&fail)throw Error();
    return Response.json({object:{
      more:{dataList:[{xxid:'1',bt:'教务',lmid:'LM_JWGG'}]},detail:{xxDto:{nr:'说明'}},
      list:[{djsbt:'选课',djskssj:'2026-12-12 12:00',djsjzsj:'2026-12-17 08:00',djsurl:'not stored'}]
    }[path]});
  };
  const data=await readSchool('info');
  assert.equal(data.notes[0].channel,'教务通知');assert.equal(data.deadlines[0].title,'选课');
  assert.ok(!JSON.stringify(data).includes('not stored'));
  const db=C.merge(C.fresh(),data);fail=true;C.merge(db,await readSchool('info'));
  assert.equal(db.deadlines.length,1);assert.ok(db.sync.info.datesUnavailable);
});
test('Submit only a reviewed, individual, online assignment. Encode text and send chosen file once',async()=>{
  site(form);
  const calls=[];
  global.fetch=async(input,options)=>{
    const path=route(input,options);
    calls.push(path);
    if(path==='zyListWj'){
      assert.equal(JSON.parse(options.body.get('aoData'))[0].value,'c1');
      return Response.json(list([sample]));
    }
    assert.equal(path,'tjzy');
    const f=options.body;
    assert.equal(options.method,'POST');
    assert.equal(f.get('xszyid'),'x1');
    assert.equal(f.get('zynr'),'<p>第一行 &lt;25 &amp; 30&gt;</p><p>&nbsp;</p><p>第二行</p>');
    assert.equal(f.get('fileupload').name,'报告.txt');
    assert.equal(await f.get('fileupload').text(),'selected file');
    assert.equal(f.get('isDeleted'),'0');
    return Response.json({result:'success'});
  };
  const payload={...item,file:Buffer.from('selected file').toString('base64'),size:13,name:'报告.txt'};
  assert.equal(await perform('submit',payload),'sent');
  assert.deepEqual(calls,['zyListWj','tjzy']);
});
test('No send for changed, missing, already submitted, group, offline, or expired assignment',async()=>{
  site(form);
  let result=list([sample]),posted=0,reads=0;
  global.fetch=async(input,options)=>{
    if(route(input,options)!=='zyListWj'){posted++;throw Error()}
    reads++;return Response.json(result);
  };
  for(const attachment of [{reviewed:false},{answer:' '},{assignment:'x2'},{courseId:'other'}]){
    assert.notEqual(await perform('submit',{...item,...attachment}),'sent');
  }
  site('https://id.tsinghua.edu.cn/f/login');
  assert.equal(await perform('submit',item),'wrongPage');
  site(form);assert.equal(reads,0);
  for(const changes of [{xszyid:'other'},{wlkcid:'other'},{bt:'不同作业'},{zytjfs:0},{zywcfs:2},{zywcfs:null},{scsj:'2026-12-04'}, {jzsj:'2002-01-01 12:00'}, {kssj:'2099-01-01 12:00'}]){
    result=list([{...sample,...changes}]);
    assert.ok(['changed','official'].includes(await perform('submit',item)));
  }
  result=list([sample]);
  assert.equal(await perform('submit',{...item,file:'eA==',name:'x',size:123}),'file');
  assert.equal(posted,0);
});
test('Lost connection after sending yields an uncertain status and never retries',async()=>{
  site(form);
  let submitted=0;
  global.fetch=async(input,options)=>{
    if(route(input,options)==='zyListWj')return Response.json(list([sample]));
    submitted++;assert.equal(options.body.get('fileupload'),'undefined');throw Error('network');
  };
  assert.equal(await perform('submit',item),'unknown');assert.equal(submitted,1);
});
test('Library counts and per-floor requests stay read-only, bounded, and independent of bookings',async()=>{
  site('https://seat.lib.tsinghua.edu.cn/home/web/f_second');
  document.body.innerText='北馆(李文正馆)\n 今日剩余5，总量20\n西馆（逸夫馆）\n今日剩余0，总量10\n文科图书馆 今日剩余1，总量7\n法律图书馆 今日剩余 90，总量 65';
  const calls=[];
  global.fetch=async(input,options)=>{
    const path=new URL(input).pathname;route(input,options);calls.push(path);
    assert.ok(path.startsWith('/api.php/areas/'));assert.ok(!options.method||options.method==='GET');
    const rows=path.endsWith('/35')?[{id:99,name:'一层',isValid:1},{id:100,isValid:0}]:
      [{name:'A区',id:20,TotalCount:'100',UnavailableSpace:15,isValid:1},{name:'B区',id:21,TotalCount:10,UnavailableSpace:120,isValid:1}];
    return Response.json({data:{list:{childArea:rows}}});
  };
  const overview=await readSchool('capacity','',[]);
  assert.equal(overview.counts.length,3);
  assert.deepEqual(overview.counts.map(a=>a.free),[5,0,1]);assert.equal(calls.length,0);
  const floors=await readSchool('capacity','35',[['today','']]);
  assert.equal(floors.floors.length,1);assert.equal(calls.length,1);
  const section=await readSchool('capacity','35',[['tomorrow','99']]);
  assert.equal(section.date,C.add(C.date(Date.now()),1));assert.equal(section.sections[0].free,85);
  assert.equal(section.sections.length,1);assert.ok(calls[2].endsWith('/date/'+section.date));
  await assert.rejects(readSchool('capacity','35',[['today','100']]));
  await assert.rejects(readSchool('seats'));
  site('https://seat.lib.tsinghua.edu.cn/user/index/book');
  const cells=['1','21','一层 A区','2026-12-20 09:00:00','备注','已使用','alert','cancel'].map(innerText=>({innerText}));
  document.querySelectorAll=()=>[{querySelector:()=>({innerText:'座位'}),querySelectorAll:()=>[{cells,querySelector:()=>null}]}];
  const records=await readSchool('seats');
  assert.equal(records.bookings.length,1);
  assert.equal(records.bookings[0].status,'已使用');assert.ok(!JSON.stringify(records).includes('cancel'));
  const db=C.merge(C.fresh(),records);
  assert.deepEqual(plans.due(db,30,true),[{source:'seats'}]);
  plans.failed(db,'seats',true);assert.deepEqual(plans.due(db,30,false,Date.now()+7200000),[]);
  assert.equal(db.bookings.length,1);
});
test('Restore 1.1 cache without losing tasks, local events, login state, or stars',()=>{
  const old={version:1,courses:[],events:[{id:'personal'}],tasks:[{id:'hw:example'}],notes:[],marks:{n:{star:true}},sync:{learn:{time:1234}}};
  const db=C.restore(old);
  assert.deepEqual(db.files,[]);assert.deepEqual(db.activities,[]);assert.deepEqual(db.bookings,[]);
  assert.equal(db.tasks[0].id,old.tasks[0].id);assert.equal(db.events[0].id,'personal');
  assert.equal(db.sync.learn.time,1234);assert.ok(db.marks.n.star);
  assert.throws(()=>C.restore({...old,version:2}));
});
test('INFO service redirects remain on a school HTTPS page and never return a sign-in link to the app',async()=>{
  site('https://info.tsinghua.edu.cn/f/info/gxfw_fg/common/index');
  let destination=null;
  location.assign=href=>{destination=href};
  const routeKey={service:'0'.repeat(32)};
  for(const to of ['http://info.tsinghua.edu.cn/test','https://example.com/','https://info.tsinghua.edu.cn.evil.example/','https://test@info.tsinghua.edu.cn/','https://learn.tsinghua.edu.cn:8484/']){
    global.fetch=async()=>Response.json({object:{roamingurl:to}});
    assert.equal(await perform('service',routeKey),'unavailable');assert.equal(destination,null);
  }
  global.fetch=async()=>Response.json({object:{roamingurl:'https://info.tsinghua.edu.cn/example'}});
  assert.equal(await perform('service',routeKey),'opening');assert.equal(destination,'https://info.tsinghua.edu.cn/example');
});
test('Seat numbers use the selected public interval and expose only available names',async()=>{
  site('https://seat.lib.tsinghua.edu.cn/home/web/f_second');
  const d=C.add(C.date(Date.now()),1);
  global.fetch=async(input,options)=>{
    route(input,options);const u=new URL(input);
    assert.equal(options.method,undefined);
    if(u.pathname==='/api.php/areadays/15')return Response.json({data:{list:[{day:d,id:75,startTime:{date:d+' 07:30'},endTime:{date:d+' 22:00'}}]}});
    assert.equal(u.pathname,'/api.php/spaces_old');assert.equal(u.searchParams.get('area'),'15');
    assert.equal(u.searchParams.get('segment'),'75');assert.equal(u.searchParams.get('startTime'),'07:30');
    return Response.json({data:{list:[{name:'A10',status:1},{name:'A2',status:1,owner:'omitted'},{name:'A5',status:0,owner:'omitted'}]}});
  };
  const p=await readSchool('spaces','15',[['tomorrow']]);
  assert.equal(p.date,d);assert.deepEqual(p.spots,['A2','A10']);assert.ok(!JSON.stringify(p).includes('omitted'));
  await assert.rejects(readSchool('spaces','15/../9',[['tomorrow']]));
});
test('Large course recovers additional files via published categories and de-duplicates simultaneous homework status',async()=>{
  site(root);
  const rows=Array.from({length:200},(_,i)=>({bt:'Example '+i,wjid:'f'+i,kjxxid:'k'+i,kjflid:'dir1'}));
  global.fetch=async(input,options)=>{
    const path=route(input,options);
    if(path==='dir1'){
      const extra=['k200','Extra',1,null,null,'Notes','2026-12-17','f200',0,128,null,null,null,'PDF'];
      return Response.json({result:'success',object:[extra,extra]});
    }
    const data={
      getCurrentAndNextSemester:{result:{id:'term1',kssj:'2026-09-10',jssj:'2027-01-10'}},
      zh:{message:'success',resultList:[{kcm:'材料',wlkcid:'c1'}]},detail:[],
      zyListWj:list([sample]),zyListYjwg:list([{...sample,scsj:'2026-12-10 13:05'}]),zyListYpg:list([]),
      pageListXsbyWgq:list([]),kjxxbByWlkcidAndSizeForStudent:{result:'success',object:rows},
      pageList:{object:{rows:[{kjflid:'dir1',bt:'资料'}]}},kctlList:{object:[]},kcdyList:{object:[]},pageListWks:list([])
    }[path];
    return Response.json(data);
  };
  const data=await readSchool('learn');
  assert.equal(data.files.length,201);assert.equal(data.files.at(-1).fileId,'f200');
  assert.equal(data.tasks.length,1);assert.equal(data.tasks[0].state,'sent');assert.ok(!data.warning);
});
