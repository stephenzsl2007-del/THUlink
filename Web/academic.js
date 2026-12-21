'use strict';
// Calendar annotations are separate from personal teaching records. A holiday
// can stop a weekly estimate, but must never hide an actual lesson or exam.
const Academic=(()=>{
  // Tsinghua's published 2026–27 autumn calendar, pp. 3, 21–25 and January.
  // https://learning.tsinghua.edu.cn/__local/F/B0/B2/7F06C69DEF1735C1C0C295375A2_0C0D75CC_37EA1EB.pdf
  // Dates here are inclusive. Do not repeat these rules in another year.
  const notice=[
    ['2026-09-20','2026-09-20','调课','改上 9 月 25 日的课','当天按周五安排上课，具体课程和教室请看个人教学日历。'],
    ['2026-09-25','2026-09-27','放假','中秋节','9 月 25 日放假，与周末连休。周五课程调至 9 月 20 日。'],
    ['2026-10-01','2026-10-07','放假','国庆节','原排课程停上。'],
    ['2026-10-10','2026-10-10','校历','按原课表上课','按当天原有课表上课。'],
    ['2027-01-01','2027-01-01','放假','元旦','原排课程停上。'],
    ['2027-01-18','2027-02-21','放假','本科生寒假','本科生寒假。','bks'],
    ['2027-01-21','2027-02-17','放假','研究生寒假','研究生寒假。','yjs'],
    ['2027-02-06','2027-02-06','节日','春节','农历正月初一。']
  ];
  const inRange=(d,ranges)=>ranges?.some(([a,b])=>a<=d&&d<=b);
  function duringBreak(role,from,through){
    return notice.some(([a,b,kind,,,who])=>kind==='放假'&&a<=from&&through<=b&&(!who||who===role));
  }
  function schoolDays(db,at,day){
    const schedule=db.sync.registrar;
    if(!schedule?.time)return [];
    const scope=schedule.requestedRanges||db.ranges;
    // The published winter break can continue beyond the Learn term end.
    const full=scope?.some(([a,b])=>a<='2026-12-31'&&b>='2026-12-01')&&
      scope?.some(([a,b])=>a<='2027-01-17'&&b>='2027-01-01')&&
      db.term?.start?.startsWith('2026-09');
    return notice.filter(([a,b,,,,role])=>(!role||db.role===role)&&
      (scope?.some(([x,y])=>x<=b&&a<=y)||full&&a>='2027-01-18'))
      .map(([a,b,kind,title,text])=>({id:'almanac:'+a,title,text,start:at(a),end:at(b)+day,
        source:'almanac',type:'全天',academic:kind}));
  }
  const testName=/(考试|考查|补考|期中考|期末考|测验|\b(?:exam|midterm)\b)/i;
  const isExam=e=>!e.academic&&e.source!=='learn'&&
    (e.source==='registrar'?testName.test(e.type):testName.test([e.type,e.title].join(' ')));
  function groupExams(records,marks={}){
    const out=[],groups=new Map();
    for(const e of records){
      if(e.source!=='registrar'||!isExam(e)){out.push(e);continue}
      const key='exam:'+JSON.stringify([e.title.normalize('NFKC').trim().replace(/\s+/g,' '),e.start,e.end,e.courseId||'']);
      if(!groups.has(key)){
        const group={...e,id:key,rooms:[],location:''};
        groups.set(key,group);out.push(group);
      }
      const room=(e.location||'').trim().replace(/\s+/g,' ');
      const g=groups.get(key);
      if(room&&!g.rooms.includes(room))g.rooms.push(room);
    }
    for(const g of groups.values()){
      g.rooms.sort((a,b)=>a.localeCompare(b,'zh-CN',{numeric:true}));
      const choice=marks[g.id]?.room;
      if(g.rooms.includes(choice))g.chosenRoom=choice;
      g.location=g.chosenRoom||g.rooms.join('、');
    }
    return out;
  }
  const topic=s=>s.match(/中秋|国庆|元旦|寒假|暑假|春节|清明|端午|劳动节|五一/)?.[0];
  function calendarNotes(db,at,day){
    const live=db.events.filter(e=>e.source==='registrar'&&e.academic);
    const notes=schoolDays(db,at,day);
    // Prefer a complete live holiday when available. Multiple one-day labels
    // for a published break are represented by a single span.
    for(const e of live){
      // Learn publishes e.g. one “调课（放假不补）” for every holiday date.
      // Keep the raw rows, show one dated span with the published name.
      if(/^调课[（(](?:放假不补|全天调整)[）)]$/.test(e.title)){
        const published=notes.find(n=>n.source==='almanac'&&
          (n.academic==='调课'||n.academic==='放假'&&!/寒假|暑假/.test(n.title))&&
          n.start<=e.start&&e.end<=n.end);
        if(published){
          published.matched=true;
          continue;
        }
      }
      const s=topic(e.title);
      const match=notes.find(n=>n.source==='almanac'&&n.start<e.end&&e.start<n.end&&
        (s&&topic(n.title)===s||n.academic==='调课'&&e.academic==='调课'));
      if(!match){notes.push(e);continue}
      if(e.start===match.start&&e.end>=match.end)notes.splice(notes.indexOf(match),1,e);
      else if(e.start<match.start||e.end>match.end)notes.push(e);
    }
    return notes;
  }
  return {groupExams,isExam,calendarNotes,inRange,duringBreak};
})();
if(typeof module!=='undefined')module.exports=Academic;
