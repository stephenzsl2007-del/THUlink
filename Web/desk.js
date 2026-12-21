'use strict';
// A service page is transient, separate from the synced course database.
const ServiceDesk=(()=>{
  let state=null;
  const roomWeeks=new ClassroomWeeks();
  let pending=null,prepareAfter=0;
  const role=()=>db.role==='yjs'?'yjs':'bks';
  const scope=vpn=>JSON.stringify([role(),!!vpn,db.term?.name,db.sync.learn?.studentName,today()]);
  const stages={portal:'正在连接信息门户',route:'正在进入教务系统',search:'正在查询教室安排',table:'正在整理教室表'};
  const ticket=()=>({id:crypto.randomUUID(),request:crypto.randomUUID()});
  const current=()=>state;
  const issueText={
    login:'请先在校方页面完成登录，返回后继续查询。',
    verify:'请在服务对应的校方页面完成验证，返回后继续查询。',
    catalog:'门户没有返回此服务的可用入口，可从应用列表或 WebVPN 打开。',
    entry:'未能直达这项服务。可以在应用内从校方入口进入，校外请先连接 WebVPN。',
    expired:'校方页面已更新，请重新查询。',
    classForm:'请在应用内打开校方页面，选择教学周后点「查询」。',
    classTable:'暂未读到所选周的完整教室表，可在应用内查看校方结果。',
    format:'校方页面的内容暂时无法识别，可在应用内查看原页。',
    network:'暂时无法连接校方系统，请检查校园网或 WebVPN 后重试。',
    timeout:'校方系统响应超时，请稍后重试。',
    busy:'请先完成当前操作，再回来查询。',
    connect:'请先连接学校，再查询个人信息。'
  };
  const key=()=>state.item.key;
  const backBtn=()=>btn('deskBack',icon('right',14)+'服务大厅','more deskBack');
  const refreshBtn=()=>btn('deskRead',icon('sync',15)+'刷新','line');
  const link=(key,word)=>btn('deskSite',word,'line',key);
  const choices=(id,label,op,value)=>`<label class="deskSelect"><span>${label}</span><select id="${id}" aria-label="${label}" ${id==='deskWeek'&&state.busy?'disabled':''}>${
    op.map(([v,t])=>`<option value="${esc(v)}" ${String(value)===String(v)?'selected':''}>${esc(t)}</option>`).join('')
  }</select></label>`;
  function paint(){
    if(!state||active!=='services')return;
    $('#body').innerHTML=view();
  }
  function stopPending(){
    if(pending)post('endHall');
    pending=null;
  }
  function clear(){
    stopPending();
    roomWeeks.clear();
    prepareAfter=0;
    if(state?.item.view==='query')post('endHall');
    state=null;
  }
  // A speculative read may only use an existing INFO connection. It never
  // starts a sync, opens a login prompt or fetches another service.
  function prepareRooms(){
    const info=db.sync.info;
    if(state||pending||active!=='services'||sample||ongoing||resetting||!info?.time||
       info.signedOut||info.needsLogin||!options.remember||!options.minutes||options.verification||
       document.hidden||Date.now()<prepareAfter||roomWeeks.get(scope(false))?.fresh)return;
    prepareAfter=Date.now()+60000;
    const ids=ticket();
    pending={...ids,scope:scope(false),stage:'portal'};
    post('hall','classrooms',{...ids,role:role(),step:'list',vpn:false,options:{}});
  }
  function leave(){
    if(state?.item.view==='query'){
      if(key()==='classrooms'&&state.busy&&!state.recovering&&state.step==='list'&&
         !state.asked&&!state.vpn&&!resetting){
        pending={id:state.id,request:state.request,stage:state.stage,scope:state.scope};
      }else post('endHall');
    }
    state=null;
  }
  function back(){
    const top=state?.scroll||0;
    leave();render();$('#body').scrollTop=top;
  }
  function open(item){
    close();
    const scroll=state?.scroll??(active==='services'?$('#body').scrollTop:0);
    leave();
    if(active!=='services')navigate('services');
    state={item,scroll,role:role(),term:'',day:0,slot:-1,
      index:0,data:null,buildings:[],type:'全部',issue:'',busy:false};
    $('#body').scrollTop=0;
    if(item.view==='query'){
      if(item.key!=='classrooms'||pending&&pending.scope!==scope(false))stopPending();
      if(item.key!=='academic'&&(sample||db.sync.info?.signedOut)){
        stopPending();
        state.issue='connect';paint();
      }else if(item.key==='classrooms'){
        state.scope=scope(false);
        const cached=roomWeeks.get(state.scope);
        if(cached)displayWeek(cached.grid,cached.at,true);
        if(pending){
          Object.assign(state,pending,{busy:true,step:'list'});
          pending=null;
          paint();
        }else if(cached?.fresh)paint();
        else query();
      }else query();
    }else paint();
  }
  function query(step='list',params={}){
    if(!state||state.busy&&step!=='list')return;
    if(step==='list'){
      state.recovering=false;
      state.id=crypto.randomUUID();
      state.liveWeek=null;
      if(key()!=='classrooms'||!state.data?.wholeWeek||state.scope!==scope(state.vpn)){
        Object.assign(state,{term:'',data:null,index:0,slot:-1,buildings:[],type:'全部'});
      }
    }
    if(key()==='classrooms'){
      state.scope=scope(state.vpn);
      state.stage=step==='list'?'portal':'search';
      state.asked=params.week;
    }
    state.request=crypto.randomUUID();
    state.issue='';
    state.busy=true;
    state.step=step;
    paint();
    post('hall',key(),{step,id:state.id,request:state.request,role:state.role,vpn:!!state.vpn,options:params});
  }
  function displayWeek(result,at,cached){
    const selected=state.buildings[state.index]?.name;
    const keepDay=!!state.data?.wholeWeek;
    const names=[...new Set(result.rows.map(r=>r.building).filter(Boolean))];
    state.buildings=['全部教学楼',...names].map(name=>({name,week:result.week}));
    state.index=Math.max(0,state.buildings.findIndex(b=>b.name===selected));
    if(!keepDay)state.day=currentDay(result);
    Object.assign(state,{data:result,at,cached,issue:''});
  }
  function currentDay(result){
    const now=today();
    return Math.max(0,result.dates.findIndex(d=>{
      const parts=d.match(/\d+/g)||[];
      return parts.length>=2&&+parts.at(-2)===+now.slice(5,7)&&+parts.at(-1)===+now.slice(8);
    }));
  }
  function requestWeek(week){
    if(state.busy)return;
    // A cached view has no provider document. Start with the requested week
    // in that case, otherwise use the already open classroom form.
    if(state.liveWeek&&!state.issue)query('building',{week,index:state.index,reload:1});
    else query('list',week?{week}:{});
  }
  function selectBuilding(index,week){
    const b=state.buildings[index];
    if(!b)return;
    state.index=index;
    if(state.data?.wholeWeek){
      if(!week||week===state.data.week){paint();return}
      if(state.busy)return;
      const cached=roomWeeks.get(scope(state.vpn),week);
      if(cached){
        displayWeek(cached.grid,cached.at,true);
        if(cached.fresh){paint();return}
      }
      requestWeek(week);
      return;
    }
    if(state.busy)return;
    state.data=null;
    query('building',{index,week:week||b.week});
  }
  // Only reuse the user's already connected INFO sync. Never send saved
  // credentials to a service, re-submit a form or repeat a challenge.
  function recover(){
    if(state.retried||state.vpn||sample||resetting||!options.remember||options.verification||
        options.login!=='enabled'||!SyncPlan.connected(db).includes('info')||key()==='academic')return false;
    state.retried=true;
    if(!ongoing)beginSync(true,'info');
    if(!ongoing)return false;
    state.busy=state.recovering=true;
    return true;
  }
  function portalReady(id){
    if(!state?.recovering||state.id!==id||key()!=='classrooms'||ongoing!=='info'||
       state.scope!==scope(false)||options.verification||db.sync.info?.signedOut||state.vpn||resetting)return;
    synced('info');
    state.earlyPortal=true;
  }
  function synced(source){
    if(source==='info'&&state?.issue==='login'&&!state.vpn&&!state.earlyPortal&&active==='services'&&!resetting){
      state.retried=true;
      query('list',state.asked?{week:state.asked}:{});
    }
  }
  function syncEnded(){
    if(state)state.earlyPortal=false;
    if(!state?.recovering)return;
    state.busy=state.recovering=false;
    paint();
  }
  function progress({id,request,stage}){
    if(!Object.hasOwn(stages,stage))return;
    if(pending?.id===id&&pending.request===request){pending.stage=stage;return}
    if(!state?.busy||state.id!==id||state.request!==request||key()!=='classrooms')return;
    state.stage=stage;
    const hint=$('.deskStage');
    if(hint)hint.textContent=stages[stage];
  }
  function receive({id,request,result}){
    if(pending?.id===id&&pending.request===request){
      if(!sample&&!resetting&&!db.sync.info?.signedOut&&pending.scope===scope(false)&&!result?.issue)
        roomWeeks.put(pending.scope,result,true);
      stopPending();
      return;
    }
    if(!state?.busy||state.id!==id||state.request!==request)return;
    state.busy=false;
    if(key()==='classrooms'&&(sample||resetting||db.sync.info?.signedOut||state.scope!==scope(state.vpn))){
      clear();render();return;
    }
    if(result?.issue){
      if(key()==='classrooms'&&state.liveWeek&&state.step==='building'&&result.issue==='expired'){
        query('list',{week:state.asked});return;
      }
      state.issue=result.issue;
      if(result.issue==='login')recover();
    }else if(key()==='classrooms'&&state.step==='list'&&result?.buildings?.length){
      state.data=null;
      state.buildings=result.buildings;
      selectBuilding(0,state.asked);
      return;
    }else if(key()==='classrooms'&&result?.wholeWeek&&Array.isArray(result.rows)){
      if(state.asked&&result.week!==state.asked){state.issue='classTable';paint();return}
      const at=Date.now();
      roomWeeks.put(state.scope,result,!state.asked,at);
      displayWeek(result,at,false);
      state.liveWeek=result.week;
    }else if(Array.isArray(result?.rows)){
      state.data=result;
      state.at=Date.now();
      if(key()==='classrooms')state.day=currentDay(result);
    }else state.issue='format';
    paint();
  }
  function returned(id){
    if(!state||state.id!==id)return;
    // The school view has been closed. Recreate its document-scoped links
    // before accepting another follow-up selection.
    const group=state.type;
    query('list',key()==='classrooms'&&state.data?.wholeWeek?{week:state.asked||state.data.week}:{});
    state.type=group;
  }
  function show(index){
    if(!state||state.busy)return;
    if(!state.id){query();return}
    post('hall',key(),{id:state.id,request:state.request,role:state.role,
      step:index===undefined?'site':'follow',options:index===undefined?{}:{index}});
  }
  function recordList(){
    const registration=key()==='registration';
    const dates=db.deadlines.filter(x=>x.end>Date.now()&&(!registration||/选课|选退|退课|补选|课序|选修|选学|志愿|选\s*课/i.test(x.title)))
      .sort((a,b)=>a.end-b.end);
    const stamp=sample?'示例内容':db.sync.info?.datesUnavailable?'未更新，请核对原页':db.sync.info?.time?'上次同步　'+time(db.sync.info.time):'尚未连接';
    const articles=notes().filter(n=>n.source==='info'||(sample&&n.kind==='校园事务')).filter(n=>!registration||/选课|补选|退课|选修/.test(n.title));
    return `<section class="card deskPanel">
      ${title('calendar',registration?'选课时间':'近期办事时间',btn('sync',icon('sync',15)+'同步门户','more','info'))}
      <p class="deskHint">${stamp}</p>
      ${dates.map(d=>`<div class="deskRow"><div class="text"><strong>${esc(d.title)}</strong><small>${d.start?time(d.start)+' — ':''}${time(d.end)}</small></div>
        ${d.start>Date.now()?chip('未开始','gray'):chip('进行中','green')}${btn('dateTask',icon('plus',14)+'待办','more',d.id)}</div>`).join('')||
        `<p class="deskNone">${registration?'门户中暂无可显示的选课时间，请在选课系统核对当前阶段。':'暂无有效办事时间，可同步信息门户后查看。'}</p>`}
    </section>
    ${registration?`<section class="card deskRow deskJump"><div class="text"><strong>选课前核对</strong><small>本学期已同步 ${db.courses.length} 门课，选课结果以校方系统为准。</small></div>
      ${btn('nav','查看课表','line','calendar')}${btn('nav','我的课程','line','courses')}${btn('deskSite','校外选课','line','registrationVPN')}</section>`:''}
    <section class="card deskPanel">${title('notes',registration?'选课通知':'校园通知',btn('deskNotices','全部校园事务'+icon('right',14),'more'))}
      ${articles.slice(0,12).map(r=>noteRow(r)).join('')||'<p class="deskNone">暂无相关通知</p>'}
    </section>`;
  }
  function transcript(data){
    if(!data.rows.length)return empty('chart','当前身份暂无成绩');
    const terms=Array.from(new Set(data.rows.map(r=>r.term))).sort().reverse();
    const rows=data.rows.filter(r=>!state.term||r.term===state.term);
    const credits=rows.reduce((n,r)=>n+Number(r.credits),0);
    return `<div class="tools deskSub"><h2>${rows.length} 门课程 <small>　所列学分 ${Number(credits.toFixed(2))}</small></h2>
      ${choices('deskSemester','学期',[['','全部学期'],...terms.map(s=>[s,s])],state.term)}</div>
      <div class="deskTable"><div class="deskMark head"><span>课程</span><span>学期</span><span>学分</span><span>成绩</span><span>绩点</span></div>
      ${rows.map(r=>`<div class="deskMark"><div class="text"><strong>${esc(r.name)}</strong><small>${esc(r.code)}</small></div>
        <span>${esc(r.term)}</span><span>${esc(r.credits)}</span><b>${esc(r.grade||'—')}</b><span>${esc(r.point||'—')}</span></div>`).join('')}</div>`;
  }
  function evaluations(data){
    const total=data.rows.length,finished=data.rows.filter(r=>r.complete).length;
    if(!total)return empty('task',data.closed?'当前不在评教开放期':'暂无评教任务');
    return `<div class="deskProgress">${chip('已完成 '+finished+' / '+total,'green')}<progress value="${finished}" max="${total}"></progress>
      <small>待评 ${total-finished} 门</small></div>
      ${[...data.rows].sort((a,b)=>a.complete-b.complete).map(r=>`<div class="deskRow">
      <div class="text"><strong>${esc(r.name)}</strong></div>${r.complete?chip('已评教','green'):chip('待评教','orange')}
      ${!r.complete?(r.index>=0?btn('deskFollow','填写问卷'+icon('right',14),'more',r.index):link('evaluation','校方问卷')):''}</div>`).join('')}
      <p>问卷由你本人在应用内填写并确认提交。返回后重新读取评教进度。</p>`;
  }
  function classroomSelector(){
    return choices('deskBuilding','教学楼',state.buildings.map((b,i)=>[i,b.name]),state.index);
  }
  function classrooms(data){
    const {day,slot}=state;
    const start=day*6;
    const building=state.buildings[state.index]?.name||data.building;
    const rows=data.wholeWeek&&state.index?data.rows.filter(r=>r.building===building):data.rows;
    const count=rows.filter(r=>slot>=0?r.states[start+slot]==='空':r.states.slice(start,start+6).includes('空')).length;
    const slots=['第一大节','第二大节','第三大节','第四大节','第五大节','第六大节'];
    const days=['一','二','三','四','五','六','日'];
    const lookup={'空':['free','空闲'],'课':['courseUse','上课'],'考':['examUse','考试'],'借':['bookUse','借用'],'已约':['bookUse','已约'],'停':['disabledUse','停用']};
    return `<div class="tools deskSub"><div class="deskLinks">${classroomSelector()}
      ${choices('deskWeek','教学周',data.weeks.map(w=>[w,'第 '+w+' 周']),data.week)}</div>
      ${choices('deskSlot','时段',[[-1,'全天'],...slots.map((s,i)=>[i,s])],slot)}</div>
      <div class="deskDays">${data.dates.map((d,i)=>btn('deskDay','周'+days[i]+'<small>'+esc(d)+'</small>',day===i?'chosen':'',i)).join('')}</div>
      <div class="deskSummary"><strong>${count} 间${slot<0?'有空闲时段':'空闲'}</strong><small>共 ${rows.length} 间 · ${esc(building)}</small></div>
      <div class="deskRoomGrid head"><span>教室</span>${slots.map(s=>'<span>'+s+'</span>').join('')}</div>
      ${rows.filter(r=>slot<0||r.states[start+slot]==='空').map(r=>`<div class="deskRoomGrid"><strong>${esc(r.name)}</strong>${
         r.states.slice(start,start+6).map((s,i)=>{
           const [tone,name]=Object.hasOwn(lookup,s)?lookup[s]:['disabledUse','未知'];
           return `<span class="${tone} ${slot===i?'picked':''}">${name}</span>`;
         }).join('')}</div>`).join('')||'<p class="deskNone">本时段没有标注为空闲的教室</p>'}`;
  }
  function guides(data){
    const types=['全部','办事指南','教务公告'];
    const visible=data.rows.filter(r=>state.type==='全部'||state.type===r.type);
    return `<div class="tools deskSub"><div class="tabs">${types.map(t=>btn('deskGroup',t,t===state.type?'on':'',t)).join('')}</div>
      <small>${data.partial?'部分栏目未能更新':'清华大学教务处'}</small></div>
      ${visible.map(r=>btn('deskFollow',chip(r.type,r.type==='办事指南'?'purple':'blue')+`<div class="text"><strong>${esc(r.name)}</strong></div><small>${esc(r.date)}</small>`+icon('right',14),'deskRow',r.index)).join('')||empty('notes','此栏目暂无可显示内容')}`;
  }
  function values(data){
    const invoice=key()==='invoice';
    const pages=Math.ceil(data.count/20);
    return (data.rows.map(r=>`<div class="deskRow"><div class="text"><strong>${esc(r.name)}</strong>${invoice?'<small>'+esc(r.date)+'</small>':''}</div>
      <b>${invoice&&r.value?'¥ ':''}${esc(r.value||'—')}</b></div>`).join('')||
        empty('file',invoice?'暂无电子发票':'暂无可查询的体测成绩'))+
      (invoice?`<div class="deskLinks deskPager">${data.page>1?btn('deskPage','上一页','line',data.page-1):''}
      <small>共 ${data.count} 项${pages?' · '+data.page+' / '+pages+' 页':''}</small>${data.page<pages?btn('deskPage','下一页','line',data.page+1):''}
      ${link('invoice','查看票据原件')}</div>`:'');
  }
  function roomStatus(){
    const next=state.asked&&state.asked!==state.data.week?'第 '+state.asked+' 周':'';
    if(state.busy)return `<div class="deskRoomUpdate" role="status">${icon('sync',15)}
      <span>${state.recovering?'正在恢复信息门户连接':next?'正在查询'+next:'正在更新教室表'}，仍可筛选第 ${state.data.week} 周的结果</span></div>`;
    if(!state.issue)return '';
    const auth=['login','verify'].includes(state.issue);
    return `<div class="deskRoomUpdate warning" role="status">${icon('info',16)}
      <span>${next}更新失败，仍显示第 ${state.data.week} 周的上次结果。${esc(issueText[state.issue]||issueText.format)}</span>
      ${auth?btn('deskShow','在应用内登录','more'):btn('deskRead','重试','more')+btn('deskVPN',state.vpn?'改用校园网':'通过 WebVPN 查询','more')}</div>`;
  }
  function readout(){
    const type=key(), d=state.data;
    const roles=type==='transcript'?`<div class="tabs deskRole">${[['bks','本科生'],['yjs','研究生']].map(([k,label])=>btn('deskRole',label,k===state.role?'on':'',k)).join('')}</div>`:'';
    const tip=['fitness','transcript','invoice'].includes(type)?'查询结果只在当前页面显示，不写入本机课程数据。':'';
    let content='';
    if(type==='classrooms'&&d?.wholeWeek){
      content=roomStatus()+classrooms(d);
    }else if(state.busy){
      content=`<div class="deskMessage" role="status">${icon('sync',25)}<strong>${state.recovering?'正在恢复信息门户连接':state.step==='building'?'正在查询'+esc(state.buildings[state.index].name)+'的教室安排':'正在读取'+esc(state.item.title)}</strong>
        ${type==='classrooms'&&!state.recovering?`<small><span class="deskStage">${stages[state.stage]}</span> · 可先返回服务大厅</small>`:
          `<small>${type==='academic'?'正在连接教务处':'正在通过学校系统查询，可随时返回服务大厅'}</small>`}</div>`;
    }else if(state.issue){
      const issue=state.issue,auth=issue==='login'||issue==='verify'||issue==='connect';
      content=`<div class="deskMessage" role="status">${icon(auth?'shield':'info',28)}
        <strong>${auth?'需要学校登录':'暂时未能读取'}</strong><small>${esc(issueText[issue]||issueText.format)}</small>
        <div class="deskLinks">${issue==='connect'?btn('connect','连接学校','primary'):auth?btn('deskShow','在应用内登录','primary'):
        btn('deskRead','重新读取','primary')+link(type,'查看校方页面')+(type!=='academic'?btn('deskVPN',state.vpn?'改用校园网':'通过 WebVPN 查询','more'):'')}</div></div>`;
    }else if(d){
      content=({transcript,evaluation:evaluations,classrooms,academic:guides,fitness:values,invoice:values})[type](d);
    }
    return `<section class="card deskPanel" aria-busy="${state.busy}">${roles}${content}</section>${tip?`<p class="fine">${tip}</p>`:''}`;
  }
  function view(){
    const item=state.item, registration=item.key==='registration';
    const footer=state.at&&state.data?(state.cached||state.issue||state.busy?'上次查询 ':'更新于 ')+time(state.at):item.description;
    const action=item.view==='query'?
      (state.busy?'':link(item.key,'校方原页')+(state.issue?'':refreshBtn())):
      btn('deskSite',registration?'进入选课系统':'进入信息门户','primary',item.key);
    return `<div class="desk">
      <div class="tools deskHeader">${backBtn()}<span class="deskDivider"></span>
        <div class="text"><h2>${esc(item.title)}</h2><small>${esc(footer)}</small></div>
        <div class="deskLinks">${action}</div></div>
      ${item.view==='query'?readout():recordList()}</div>`;
  }
  function handle(a,v){
    if(a==='deskSite'){
      close();
      const samePage=!state?.data?.wholeWeek||state.data.week===state.liveWeek||state.issue;
      if(state?.id&&v===key()&&samePage&&(!state.issue||['login','verify','format','classForm','classTable'].includes(state.issue))){show();return true}
      post('service',v,{role:state?.role||db.role});
      return true;
    }
    if(!state||active!=='services')return false;
    switch(a){
      case 'deskBack':back();break;
      case 'deskRead':
        if(state.busy)break;
        state.retried=false;
        if(key()==='classrooms'&&state.data?.wholeWeek)requestWeek(state.issue&&state.asked||state.data.week);
        else query();
        break;
      case 'deskVPN':state.vpn=!state.vpn;state.retried=false;query();break;
      case 'deskShow':show();break;
      case 'deskFollow':show(Number(v));break;
      case 'deskRole':if(v!==state.role){
        state.role=v;
        if(state.issue!=='connect')query();else paint();
      }break;
      case 'deskDay':state.day=Number(v);paint();break;
      case 'deskNotices':navigate('notes','campus');break;
      case 'deskGroup':state.type=v;paint();break;
      case 'deskPage':query('page',{page:Number(v)});break;
      default:return false;
    }
    return true;
  }
  for(const event of ['pointerover','focusin'])document.addEventListener(event,e=>{
    if(active==='services'&&!state&&e.target.closest('[data-a=service][data-v=classrooms]'))prepareRooms();
  });
  document.addEventListener('change',e=>{
    if(!state||active!=='services'||state.busy&&(!state.data?.wholeWeek||e.target.id==='deskWeek'))return;
    const v=e.target.value;
    switch(e.target.id){
      case 'deskSemester':state.term=v;paint();break;
      case 'deskBuilding':selectBuilding(+v);break;
      case 'deskWeek':selectBuilding(state.index,+v);break;
      case 'deskSlot':state.slot=+v;paint();break;
    }
  });
  return {current,view,open,back,leave,clear,prepareRooms,progress,portalReady,receive,returned,handle,synced,syncEnded};
})();
