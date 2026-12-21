'use strict';
// All campus dates use China Standard Time, even when the Mac is travelling.
const Campus = (() => {
  const calendar=typeof Academic==='undefined'?require('./academic'):Academic;
  const day = 86400000, zone = 8 * 3600000;
  const at = (d,t='00:00') => Date.parse(d+'T'+t+'+08:00');
  const date = t => new Date(+t+zone).toISOString().slice(0,10);
  const clock = t => new Date(+t+zone).toISOString().slice(11,16);
  const pad = n => String(n).padStart(2,'0');
  const add = (d,n) => date(at(d)+day*n);
  const dow = d => (new Date(at(d)+zone).getUTCDay()+6)%7;
  const monday = d => add(d,-dow(d));
  const fmt = (t,y=false) => {
    const [a,b,c] = (typeof t==='string'?t:date(t)).split('-');
    return (y?a+'年':'')+(+b)+'月'+(+c)+'日';
  };
  const firstWeek = start=>add(monday(start),dow(start)>=5?7:0);
  const week = (d,start)=>Math.floor((at(d)-at(firstWeek(start)))/(day*7))+1;
  const fresh = () => ({courses:[],events:[],tasks:[],notes:[],files:[],activities:[],bookings:[],deadlines:[],stars:[],sync:{},marks:{},role:'bks',ranges:[],version:1});
  const periods = [null,['08:00','09:35'],['09:50','12:15'],['13:30','15:05'],['15:20','16:55'],['17:05','18:40'],['19:20','21:45']];
  function parseMeeting(raw) {
    const international=raw.match(/^section\s*([1-6])\s*of\s*([a-z]+)\.?\s*\(([^)]*)\)\s*[,，]?\s*(.*)/i);
    if(international){
      const [,number,weekday,when,place]=international;
      const n=['mon','tue','wed','thu','fri','sat','sun'].indexOf(weekday.slice(0,3).toLowerCase());
      if(n<0)return null;
      const w=when.toLowerCase().replace(/weeks?|wks?|\s/g,'');
      const spec=({odd:'单',even:'双',all:'全',full:'全',every:'全',first8:'前八',last8:'后八'})[w]||w;
      raw='星期'+'一二三四五六日'[n]+'第'+number+'节('+spec+')，'+place;
    }
    const match = raw.trim().match(/^(?:星期|周|礼拜)([一二三四五六日天])\s*第?(\d)节\s*(?:[(（]([^）)]*)[）)])?\s*[,，]?\s*(.*)$/);
    if(!match||!periods[match[2]])return null;
    const [,weekday,period,rule='',location]=match;
    const spec=rule.replace(/\s|第|周/g,'');
    let weeks=[];
    for(let i=1;i<=53;i++){
      if(!spec||spec==='全'||spec==='每'||(spec==='单'&&i%2===1)||(spec==='双'&&i%2===0)||
        (spec==='前八'&&i<=8)||(spec==='后八'&&i>8&&i<=16)||
        spec.split(/[,，、;；]/).some(s=>{let [a,b=a]=s.split(/[-~～–—至]/);return +a<=i&&i<=+b})) weeks.push(i);
    }
    return weeks.length?{weeks,index:weekday==='天'?6:'一二三四五六日'.indexOf(weekday),period:+period,location}:null;
  }
  function infer(db,notes=calendar.calendarNotes(db,at,day)) {
    if(!db.term?.start)return [];
    // A successful personal calendar takes priority throughout the chosen
    // range, including empty days. Missing months keep previous real records.
    const selected=db.sync.registrar?.time?db.sync.registrar.requestedRanges:[];
    const covered=d=>calendar.inRange(d,db.ranges)||calendar.inRange(d,selected)||
      notes.some(n=>['放假','停课','调课'].includes(n.academic)&&n.start<=at(d)&&at(d)<n.end);
    let all=[],begin=db.term.start,end=db.term.end||add(begin,111);
    for(const c of db.courses)for(const raw of c.meetings||[]){
      const m=parseMeeting(raw);if(!m)continue;
      for(const w of m.weeks){
        const d=add(firstWeek(begin),7*(w-1)+m.index);
        if(d<begin||d>end||covered(d)) continue;
        const [from,to]=periods[m.period];
        all.push({id:'meeting:'+c.id+':'+d+':'+m.period,courseId:c.id,title:c.title,location:m.location,start:at(d,from),end:at(d,to),source:'learn',type:'推算课程'});
      }
    }
    return all;
  }
  function unique(list) {
    return Array.from(new Map(list.map(r=>[r.id,r])).values());
  }
  function agenda(db) {
    const seen=new Set();
    const notes=calendar.calendarNotes(db,at,day);
    const records=calendar.groupExams(db.events.filter(e=>!(e.source==='registrar'&&e.academic)),db.marks);
    return [...records,...notes,...infer(db,notes)].sort((a,b)=>a.start-b.start).filter(e=>{
      const k=JSON.stringify([e.title.trim(),e.start,e.end,e.location||'',e.academic||'',e.courseId||'']);
      if(seen.has(k))return false;
      seen.add(k);return true;
    });
  }
  const rich=typeof SchoolText==='undefined'?require('./school-text'):SchoolText;
  function cleanSchoolRecords(snapshot,source){
    if(snapshot.schoolTextVersion===rich.version)return;
    // Migrate only school fields. Never transform personal notes, calendar
    // imports, identifiers, links, file contents or submission drafts.
    for(const key of ['courses','tasks','notes','activities','files','events','deadlines']){
      for(const row of snapshot[key]||[]){
        if(!['learn','info','registrar'].includes(source||row.source))continue;
        for(const field of ['text','title','course','teacher','author','folder','location']){
          if(typeof row[field]==='string')row[field]=rich.plain(row[field]);
        }
        if(Array.isArray(row.meetings))row.meetings=row.meetings.map(rich.plain);
      }
    }
    snapshot.schoolTextVersion=rich.version;
  }
  function restore(data){
    if(data?.version!==1||!['courses','events','tasks','notes'].every(key=>Array.isArray(data[key])))throw Error('本地数据格式无法识别');
    const upgraded={...fresh(),...data};
    for(const key of ['files','activities','bookings','deadlines','stars'])if(!Array.isArray(upgraded[key]))upgraded[key]=[];
    cleanSchoolRecords(upgraded);
    return upgraded;
  }
  function sameRecord(a,b){
    return !!a&&!!b&&['id','source','title','course','courseId','state','due','time','attachmentName','submitted','graded']
      .every(k=>a[k]===b[k]);
  }
  function merge(db,p) {
    const source=p.source;
    if(['learn','info','registrar'].includes(source))cleanSchoolRecords(p,source);
    // A failed or skipped detail request must not erase an unchanged item's
    // last known text. Honour an explicitly empty body from a successful fetch.
    if(source==='info'||(source==='learn'&&db.term?.name===p.term?.name)){
      for(const group of source==='learn'?['tasks','notes']:['notes']){
        const previous=new Map(db[group].filter(r=>r.source===source).map(r=>[r.id,r]));
        for(const row of p[group]||[]){
          const old=previous.get(row.id);
          if(!Array.isArray(row.attachments)&&Array.isArray(old?.attachments)&&sameRecord({...row,source},old)){
            row.attachments=old.attachments;
            row.attachmentsAt=old.attachmentsAt;
            if(old.detailVersion&&old.text===row.text&&!!old.hasImages===!!row.hasImages&&
               (!row.hasImages||row.imageRevision&&old.imageRevision===row.imageRevision))
              row.detailVersion=old.detailVersion;
            if(!row.text&&old.fromDetail&&old.text){
              row.text=old.text;
              row.fromDetail=true;
              row.cachedText=true;
            }
          }
        }
      }
      const key=source==='learn'?'tasks':'notes';
      const previous=new Map(db[key].filter(row=>row.source===source).map(row=>[row.id,row]));
      for(const row of p[key]||[]){
        if(!row.bodyUnavailable||row.text)continue;
        const old=previous.get(row.id);
        if(old?.text&&['title','course','courseId','state','due','time'].every(k=>old[k]===row[k])){
          row.text=old.text;
          row.cachedText=true;
        }
      }
    }
    if(source==='learn'){
      // Keep the previous snapshot for any groups that could not be read.
      if(db.term?.name===p.term.name && p.missing?.length){
        for(const [id,key] of p.missing){
          if(key==='meetings'){
            const course=p.courses.find(c=>c.id===id);
            if(course)course.meetings=db.courses.find(c=>c.id===id)?.meetings||[];
          }else{
            const list=['files','notes'].includes(key)?key:['discussion','question','survey'].includes(key)?'activities':'tasks';
            const lost=(db[list]||[]).filter(x=>x.source==='learn'&&x.courseId===id&&
              (list==='tasks'?x.state===key:list==='activities'?x.kind===key:true));
            p[list]=[...lost,...(p[list]||[])];
          }
        }
      }
      db.term=p.term;
    }
    if(source==='registrar') {
      if(db.role!==p.role){db.ranges=[];db.events=db.events.filter(e=>e.source!==source)}
      db.role=p.role;
      if(p.emptyBreaks?.length&&db.events.some(e=>e.source===source&&!e.academic&&calendar.inRange(date(e.start),p.emptyBreaks))){
        p.warning='假期内仍有上次同步的安排，请在教学日历核对。';
      }
      if(p.ranges.length)db.ranges.push(...p.ranges);
      db.ranges=Array.from(new Map(db.ranges.map(r=>[r.join('/'),r])).values());
    }
    for(const key of ['courses','notes','tasks','events','files','activities','bookings','deadlines'])if(p[key]){
      const keep=(db[key]||[]).filter(r=>r.source!==source||source==='file'||
        (source==='registrar'&&!p.ranges.some(([a,b])=>a<=date(r.start)&&date(r.start)<=b)));
      db[key]=unique([...keep,...p[key].map(r=>({...r,source}))]);
    }
    db.schoolTextVersion=rich.version;
    db.sync[source]={time:Date.now(),warning:p.warning||'',...(db.sync[source]?.unified?{unified:true}:{})};
    if(source==='learn'){
      const name=rich.studentName(p.studentName);
      if(name)db.sync.learn.studentName=name;
    }
    if(source==='info'&&p.datesUnavailable)db.sync.info.datesUnavailable=true;
    if(source==='registrar')Object.assign(db.sync[source],{vpn:p.vpn??true,learnCalendar:p.learnCalendar===true,requestedRanges:p.requestedRanges||p.ranges});
    return db;
  }
  function demo(now=Date.now()) {
    const db=fresh(),today=date(now),mon=monday(today);
    db.term={start:add(mon,-56),end:add(mon,62),name:'示例学期'};
    db.courses=['数据结构','线性代数','大学物理','计算机系统概论','学术英语','人工智能导论'].map((title,i)=>({
      title,id:'course'+i,teacher:['陈老师','李老师','周老师','张老师','王老师','徐老师'][i],source:'demo',meetings:[]
    }));
    let rooms=['六教 6A201','三教 3201','四教 4102','东主楼 9-101','文南楼 204','六教 6C300'];
    for(let j=-7;j<14;j++){
      const d=add(mon,j),n=dow(d);
      let items=d===today?[[0,1],[1,3],[4,6]]:[[[2,1],[1,4]],[[0,2],[3,3],[5,6]],[[4,1],[2,3]],[[3,2],[1,3]],[[5,1],[0,4]],[[2,3]],[[4,6]]][n];
      items.forEach(([i,k])=>{
        const [a,b]=periods[k], c=db.courses[i];
        db.events.push({title:c.title,courseId:c.id,id:d+'-'+k,location:rooms[i],start:at(d,a),end:at(d,b),source:'demo',type:'课程'});
      });
    }
    db.tasks=[
      [0,'实验三 · 二叉树的遍历',0,'23:59','实现先序、中序和后序遍历，分析时间复杂度，附上测试结果。'],
      [1,'第八章  特征值与特征向量',1,'22:00','完成第八章习题 1、3、7，写出完整推导。'],
      [4,'Reading Response 04',3,'23:59','阅读本周文章，撰写一篇 300 词的英文短评。'],
      [3,'存储器层次结构实验',5,'16:00','提交实验代码与实验报告。'],
      [2,'波动光学练习',-2,'21:00','完成干涉与衍射习题。','sent'],
      [5,'搜索算法实验',-5,'23:00','比较不同搜索算法的表现。','graded']
    ].map(([i,title,n,t,text,state='todo'],k)=>({id:'t'+k,title,text,due:at(add(today,n),t),course:db.courses[i].title,courseId:db.courses[i].id,state,source:'demo'}));
    db.files=[
      [0,'第 8 讲 · 二叉树与遍历','PDF',2450000,'课堂讲义',true],
      [1,'特征值与特征向量习题','PDF',734000,'课后练习'],
      [2,'实验指导书 · 波动光学','DOCX',1240000,'实验资料'],
      [4,'Unit 4 · Academic Writing','PPTX',8750000,'课堂讲义'],
      [3,'存储器实验框架','ZIP',4740000,'实验资料',true],
      [5,'启发式搜索与路径规划','PDF',3250000,'课堂讲义'],
      [0,'习题课 · 栈与队列','PDF',854000,'课后练习']
    ].map(([i,title,ext,size,folder,important],k)=>({title,ext,size,folder,important,id:'dfile'+k,source:'demo',
        time:now-(k*11+1)*3600000,course:db.courses[i].title,courseId:db.courses[i].id}));
    db.activities=[
      [0,'递归与迭代的空间开销','discussion',6],
      [2,'实验误差的有效数字如何保留？','question',2],
      [4,'课堂展示时间选择','survey',0],
      [1,'习题课问题汇总','discussion',4],
      [3,'实验报告的格式要求','question',1]
    ].map(([i,title,kind,replies],k)=>({id:'dact'+k,title,kind,replies,source:'demo',course:db.courses[i].title,courseId:db.courses[i].id,
      time:now-(k+1)*3600000,author:db.courses[i].teacher,label:'投票',due:kind==='survey'?now+86400000:null}));
    db.deadlines=[{id:'dDeadline',title:'选课调整阶段',start:now-day,end:now+day*3,source:'demo'}];
    db.notes=[
      ['关于期末考试安排的通知','教务处','近期请留意教务系统的个人考试安排，核对考试时间与地点。如有冲突，请及时与院系教务老师联系。',0],
      ['本周习题课教室调整','数据结构','本周习题课调整至六教 6A201，时间不变。欢迎大家带着问题来讨论。',2],
      ['图书馆延长开放时间公告','图书馆','考试周期间阅览室延长开放时间，详情请关注图书馆主页。',0],
      ['课程论文选题说明','学术英语','请在下次课前准备两至三个论文选题。',1],
      ['实验报告格式要求','大学物理','实验报告需写明实验步骤、数据分析和误差来源。',2]
    ].map(([title,course,text,x],i)=>({title,course,text,id:'n'+i,time:now-(i*7+.5)*3600000,read:i>2,source:'demo',kind:x?'课程公告':'校园事务',courseId:x?db.courses.find(c=>c.title===course).id:''}));
    return db;
  }
  return {day,zone,at,date,clock,pad,add,dow,monday,fmt,week,fresh,restore,parseMeeting,infer,agenda,isExam:calendar.isExam,merge,demo,unique,sameRecord};
})();
if(typeof module!=='undefined')module.exports=Campus;
