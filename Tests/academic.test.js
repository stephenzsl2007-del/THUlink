'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const C=require('../Web/model'),file=require('../Web/calendar'),reader=require('../Sources/reader');
const exam=(id,room,extra={})=>({id,location:room,source:'registrar',title:'线性代数（1）',start:C.at('2027-01-04','08:00'),end:C.at('2027-01-04','10:00'),type:'考试',...extra});
const read=rows=>{
  global.location=new URL('https://learn.tsinghua.edu.cn/f/wlxt/calendar/student/view');
  return reader('registrar','bks',[['2027-01-01','2027-01-20']],null,JSON.stringify([{key:'2027-01',rows}]));
};
test('Five sittings survive fourteen raw room records, exports and manual choices',()=>{
  const db=C.fresh();
  for(const [i,n] of [5,1,4,2,2].entries())for(let j=0;j<n;j++)db.events.push(exam(i+'-'+j,'教室 '+(j+1),{title:'课程'+i}));
  let list=C.agenda(db).filter(C.isExam);
  assert.equal(list.length,5);
  assert.deepEqual(list.map(e=>e.rooms.length),[5,1,4,2,2]);
  assert.equal(db.events.length,14);
  const first=list[0];
  const export1=file.encode(list,[]);
  assert.equal(export1.match(/BEGIN:VEVENT/g).length,5);
  assert.equal(export1.match(/LOCATION:/g).length,1);
  db.marks[first.id]={room:'教室 3'};
  list=C.agenda(C.restore(JSON.parse(JSON.stringify(db))));
  assert.equal(list[0].chosenRoom,'教室 3');
  assert.ok(file.encode(list,[]).includes('LOCATION:教室 3'));
  db.events.splice(2,1);
  assert.equal(C.agenda(db)[0].chosenRoom,undefined);
});
test('Do not combine other sessions, normal classes or personal entries with a school exam',()=>{
  const db=C.fresh();
  db.events=[exam('1','A'),exam('2','B'),exam('3','B',{end:C.at('2027-01-04','10:30')}),
    exam('4','C',{source:'local',title:'考试复习'}),exam('5','D',{type:'课表'}),exam('6','E',{type:'课表'})];
  const all=C.agenda(db);
  assert.equal(all.length,5);assert.equal(all.filter(C.isExam).length,3);
  assert.equal(all.filter(e=>e.type==='课表').length,2);
});
test('A real school calendar suppresses weekly estimates on blank days, including the old cache',()=>{
  const db=C.fresh();
  db.term={start:'2026-09-12',end:'2027-02-14'};
  db.courses=[{id:'course',title:'高数',meetings:['星期五第1节(全周)，A']}];
  assert.ok(C.infer(db).length>15);
  db.ranges=[['2026-12-01','2026-12-31']];
  db.sync.registrar={time:1,requestedRanges:[['2026-09-12','2027-02-14']]};
  db.events=[exam('exception','A',{type:'调课',start:C.at('2027-01-01','10:00'),end:C.at('2027-01-01','11:00')})];
  assert.equal(C.infer(db).length,0);
  const list=C.agenda(db);
  assert.ok(list.some(e=>e.title==='元旦'));
  assert.ok(list.some(e=>e.id==='exception'));
  const holiday=list.find(e=>e.title==='国庆节');
  assert.equal((holiday.end-holiday.start)/C.day,7);
  assert.ok(file.encode(list,[]).includes('DTEND;VALUE=DATE:20261008'));
  assert.ok(list.some(e=>e.title==='本科生寒假'));
  db.role='yjs';
  assert.equal(C.date(C.agenda(db).find(e=>e.title==='研究生寒假').start),'2027-01-21');
});
test('Live all-day notices supersede published duplicates and never count as individual exams',async()=>{
  const db=C.fresh();
  const result=await read([{start:'2027-01-01',title:'元旦放假',type:'校历',allDay:true},
    {start:'2027-01-03',title:'考试周',end:'2027-01-10',allDay:true},
    {start:'2027-01-05 09:00',end:'2027-01-05 11:00',title:'高数',type:'考试'}]);
  C.merge(db,result);
  const list=C.agenda(db);
  assert.equal(list.filter(C.isExam).length,1);
  assert.equal(list.filter(x=>/元旦/.test(x.title)).length,1);
  assert.ok(list.some(e=>e.title==='元旦放假'&&e.source==='registrar'));
});
test('A holiday-only month and a malformed lesson cannot wipe previous timed records',async()=>{
  const db=C.fresh();db.events=[exam('old','A')];
  const result=await read([{start:'2027-01-04',title:'新春假期',allDay:true},
    {start:'2027-01-04 09:00',title:'缺少结束'}]);
  assert.ok(result.warning);assert.deepEqual(result.ranges,[]);
  C.merge(db,result);
  assert.ok(db.events.some(e=>e.id==='old'));
});
test('Teaching portal accepts calendar-only rows without times and keeps separate exams',async()=>{
  global.location=new URL('https://zhjw.cic.tsinghua.edu.cn/jxmh.do');
  global.fetch=async()=>new Response(JSON.stringify([
    {nq:'20270101',nr:'元旦',fl:'校历'},
    {nq:'2027-01-02',nr:'数学',fl:'考试',dd:'A',kssj:'09:00',jssj:'10:00'},
    {nq:'2027-01-02',nr:'数学',fl:'考试',dd:'A',kssj:'10:00',jssj:'11:00'}]));
  const r=await reader('registrar','bks',[['2027-01-01','2027-01-04']]);
  assert.equal(r.events.length,3);
  assert.equal(r.events[0].type,'全天');
});
test('Daily generic changes are grouped with the published holiday, actual classes remain',()=>{
  const db=C.fresh();
  db.sync.registrar={time:1,requestedRanges:[['2026-09-12','2026-10-31']]};
  const d=C.at('2026-10-01');
  for(let i=0;i<7;i++)db.events.push({source:'registrar',title:'调课（放假不补）',type:'全天',
    start:d+i*C.day,end:d+(i+1)*C.day,academic:'调课',id:'change'+i});
  const list=C.agenda(db).filter(e=>e.start>=d&&e.start<d+7*C.day);
  assert.equal(list.length,1);assert.equal(list[0].title,'国庆节');
  assert.equal(list[0].matched,true);assert.equal(db.events.length,7);
});
test('Only a verified blank vacation page closes coverage. A failed fetch or old lesson still needs review',async()=>{
  const jan={key:'2027-01',rows:[{start:'2027-01-03 09:00',end:'2027-01-03 10:30',title:'课堂'}]};
  const feb={key:'2027-02',rows:[],confirmedEmpty:true};
  global.location=new URL('https://learn.tsinghua.edu.cn/f/wlxt/calendar/student/view');
  const parse=(pages,end='2027-02-14')=>reader('registrar','bks',[['2027-01-01','2027-01-20'],['2027-01-21','2027-02-04'],['2027-02-05',end]],null,JSON.stringify(pages));
  const data=await parse([jan,feb]);
  assert.equal(data.warning,'');
  assert.ok((await parse([jan])).warning);
  assert.ok((await parse([jan,{...feb,confirmedEmpty:false}])).warning);
  assert.ok((await parse([jan,feb],'2027-02-24')).warning);
  const db=C.fresh();
  db.events=[exam('cached','A',{start:C.at('2027-02-06','09:00'),end:C.at('2027-02-06','10:00')})];
  C.merge(db,data);assert.ok(db.sync.registrar.warning);
  assert.ok(db.events.some(e=>e.id==='cached'));
});
