'use strict';
const $=s=>document.querySelector(s);
const {at,date,clock,add,dow,monday,fmt,day,pad,week}=Campus;
const today=()=>date(Date.now());
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const post=(action,value='',extra={})=>window.webkit.messageHandlers.native.postMessage({action,value,...extra});
const names={home:'今日概览',calendar:'我的课表',task:'作业待办',notes:'通知中心',courses:'我的课程',files:'课程资料',library:'图书馆',services:'服务大厅',settings:'数据与设置'};
const links=[['learn','网络学堂','learn'],['portal','信息门户','info']];
const weekNames='一二三四五六日';
const origin={learn:'网络学堂',info:'信息门户',seats:'图书馆座位',rooms:'研读间',registrar:'教学日历',almanac:'清华校历',local:'本地添加',file:'日历导入',demo:'示例数据'};
let db=Campus.fresh(),sample=true,active='home',chosen=today(),filter='',layout='grid',agenda=[],ready=false,noticeTimeout,dialogAction,initialDay=today();
const btn=(action,html,cls='',value='',tip='')=>`<button type="button" data-a="${action}" data-v="${esc(value)}" class="${cls}" ${tip?'title="'+esc(tip)+'" aria-label="'+esc(tip)+'"':''}>${html}</button>`;
const nav=(k,t='查看全部')=>btn('nav',t+icon('right',14),'more',k);
const ib=(a,k,label,v='')=>btn(a,icon(k,17),'ib',v,label);
const chip=(text,color='purple')=>`<span class="tag ${color}">${esc(text)}</span>`;
const empty=(key,t,h='')=>`<div class="empty">${icon(key,27)}<strong>${esc(t)}</strong><small>${esc(h)}</small></div>`;
const title=(key,t,action='')=>`<div class="section"><h2>${icon(key,20)}${t}</h2>${action}</div>`;
const time=t=>t?fmt(t)+' '+clock(t):'时间待确认';
const relative=t=>!t?'时间待定':date(t)===today()?'今天 '+clock(t):date(t)===add(today(),1)?'明天 '+clock(t):fmt(t)+' '+clock(t);
const marked=n=>db.marks[n.id]||{};
const read=n=>marked(n).read??n.read;
const done=t=>t.state!=='todo';
const overdue=t=>!done(t)&&t.due&&t.due<Date.now();
const todo=()=>db.tasks.filter(t=>!done(t)&&!overdue(t)).sort((a,b)=>(a.due||Infinity)-(b.due||Infinity));
const notes=()=>[...db.notes].sort((a,b)=>b.time-a.time);
const listOn=d=>agenda.filter(e=>e.start<at(d)+day&&e.end>at(d));
function badge(n){return n?`<b class="badge">${n>99?'99+':n}</b>`:''}
function notify(s){clearTimeout(noticeTimeout);$('#toast').textContent=s;$('#toast').hidden=false;noticeTimeout=setTimeout(()=>$('#toast').hidden=true,3600)}

let options={minutes:30,remember:true,login:'off'},preferencesReady=false,ongoing='',forcedRun=false,failures=0,successes=0,resetting=false;
const periods={0:'关闭',15:'每 15 分钟',30:'每 30 分钟',60:'每小时',180:'每 3 小时'};
function syncLabel(){
  if(resetting)return '正在清除登录状态';
  if(ongoing)return ongoing==='waiting'?'正在准备同步':'同步中 · '+origin[ongoing];
  if(sample)return '正在浏览示例';
  const keys=SyncPlan.connected(db);
  if(options.login==='removal')return '钥匙串待清理';
  if(options.verification)return '等待学校验证';
  if(options.login==='locked')return '钥匙串待授权';
  if(options.login==='paused')return options.issue==='rejected'?'请检查保存的密码':'自动续登待确认';
  if(keys.some(k=>db.sync[k].needsLogin))return '有来源需要登录';
  if(!keys.length)return Object.keys(db.sync).length?'数据保存在本机':'本地空间';
  if(keys.some(k=>db.sync[k].error||db.sync[k].warning))return '部分数据未更新';
  if(!options.minutes)return '自动同步已关闭';
  return '自动同步 · '+options.minutes+' 分钟';
}
function statusUpdate(){
  const label=syncLabel();
  post('status',label,{connected:!sample&&SyncPlan.connected(db).length>0});
  document.querySelectorAll('.runAll').forEach(b=>{
    b.disabled=!!ongoing||resetting;
    b.innerHTML=icon('sync',15)+(ongoing?esc(label):'立即全部同步');
  });
  document.querySelectorAll('.joinSchool,.source button,.schoolAccount .more').forEach(b=>b.disabled=!!ongoing||resetting);
  if(ongoing)document.querySelectorAll('.joinState').forEach(el=>el.textContent=label);
  document.querySelectorAll('.bookingGroup [data-a=connectFeed]').forEach(b=>b.disabled=!!ongoing||resetting);
  const button=$('.refreshCalendar');
  if(button){
    button.disabled=!!ongoing||resetting;
    if(ongoing)button.innerHTML=icon('sync',15)+(ongoing==='registrar'?'同步课表中':'正在同步');
  }
  const el=$('.status');
  if(el){el.innerHTML='<i></i>'+esc(label);el.classList.toggle('attention',['paused','locked','removal'].includes(options.login)||!!SyncPlan.connected(db).find(k=>db.sync[k].needsLogin||db.sync[k].error))}
}
function nowButton(){
  return SyncPlan.connected(db).length?btn('refreshAll',icon('sync',15)+(ongoing?'正在同步':'立即全部同步'),'line runAll'):'';
}
function loginAdvice(){
  if(options.login==='locked')return 'THUlink 暂时无法读取钥匙串。解锁后会再试，也可现在通过 macOS 授权。';
  if(options.verification)return origin[options.verification]+'需要学校验证，请在 5 分钟内继续。';
  if(options.login==='paused')return ({
    verification:'校方要求额外验证。请从'+(origin[options.pending]||'学校来源')+'重新登录。',
    rejected:'学校未接受登录。请核对账号和密码，THUlink 不会自动重试密码。',
    redirect:'学校登录跳转未完成。请在校方页面确认登录。',
    interrupted:'认证过程中连接中断。THUlink 会继续检查登录状态，暂不重复提交密码。',
    stalled:'登录后没有返回学校系统。请检查是否有额外验证。'
  })[options.issue]||'上次登录结果未知。确认密码有效后，可恢复续登并同步已连接的来源。';
  return '';
}
function recoveryButton(){
  if(!options.remember||ongoing)return '';
  if(options.verification)return btn('continueVerification','继续验证','line');
  if(options.login==='locked')return btn('resumeLogin','授权钥匙串','line');
  if(options.login==='paused')return options.issue==='rejected'?btn('setupLogin','更新密码','line'):btn('resumeLogin','恢复并同步','line');
  return '';
}
function loginControls(){
  const state=options.login||'off';
  const blocked=state==='paused'||state==='locked';
  const remove=state==='removal';
  const saved=state!=='off';
  const hint=!options.remember&&!remove?'请先开启「在本机保留登录状态」。':loginAdvice()||({
    off:'可选用本机钥匙串，供学堂、信息门户、教学日历及统一连接的图书馆来源续登。',
    enabled:'账号已存入本机钥匙串。仅在清华统一认证页续登，适用于已连接的教学和图书馆来源。',
    removal:'已停用续登。钥匙串凭据未能删除，请解锁后重试。'
  })[state];
  const label=({off:'未开启',enabled:'已开启',paused:options.verification?'待验证':'待确认',locked:'待授权',removal:'待删除'})[state];
  return `<div class="prefs loginOptions"><div><strong>自动续登　<small class="${blocked||remove?'caution':''}">${label}</small></strong><p>${hint}</p></div>
    <div class="loginTools">${options.remember&&!remove&&options.issue!=='rejected'?btn('setupLogin',saved?'更新密码':'设置自动续登',saved?'more':'line'):''}
    ${recoveryButton()}
    ${saved?btn('forgetLogin',remove?'重试删除':'删除密码','more redtext'):''}</div></div>`;
}
function syncPreferences(){
  const next=SyncPlan.next(db,options.minutes,options.login);
  const state=ongoing?syncLabel():!options.minutes?'已关闭定时更新':!SyncPlan.connected(db).length?'连接并保存一个学校来源后开始':!next?'请先重新登录':next<=Date.now()?'等待同步':'下次约 '+clock(next)+' 更新';
  return `<section class="card preferences syncOptions">${title('sync','登录与自动同步',nowButton())}
    <div class="prefs"><div><strong>在本机保留登录状态</strong><p>各学校系统分别决定登录有效期。登录过期后，已同步的内容仍可查看。</p></div>
    <input id="remember" class="switch" aria-label="在本机保留登录状态" type="checkbox" ${options.remember?'checked':''}></div>
    ${loginControls()}
    <div class="prefs"><div><strong>自动同步　<small>${esc(state)}</small></strong><p>更新所有已连接的学校来源。关窗后在菜单栏运行，⌘Q 退出。</p></div>
    <select id="frequency" aria-label="自动同步间隔">${Object.entries(periods).map(([k,t])=>`<option value="${k}" ${+k===options.minutes?'selected':''}>${t}</option>`).join('')}</select></div>
  </section>`;
}
function connectSchool(selected=SyncPlan.keys){
  if(!ready||!preferencesReady||resetting||dialogAction||ongoing||Direct.isOpen())return;
  if(options.verification){post('continueVerification');return}
  personal();
  SyncPlan.enroll(db,selected);
  persist();
  refreshView();
  beginSync(true,selected);
}
function beginSync(forced=false,only=''){
  if(!ready||sample||!preferencesReady||resetting||ongoing||dialogAction)return;
  if(options.verification&&!forced)return;
  const plans=SyncPlan.due(db,options.minutes,forced,Date.now(),options.remember?options.login:'off').filter(p=>
    Array.isArray(only)?only.includes(p.source):
    only==='expired'?SyncPlan.recoverable(p.source,options.login,db.sync[p.source])&&db.sync[p.source]?.needsLogin:
    only==='renew'?SyncPlan.recoverable(p.source,options.login,db.sync[p.source]):!only||p.source===only);
  if(!plans.length){if(forced&&only!=='expired')notify('请先连接学校并保存数据');return}
  forcedRun=forced;failures=0;successes=0;ongoing='waiting';
  statusUpdate();
  post('auto','',{plans,forced,connect:Array.isArray(only)});
}
function refreshView(){
  if(!ready)return;
  render();
  if($('#overlay .sources'))connect();
}
function refreshEvent(event,payload){
  if(event==='preferences'){
    options=JSON.parse(payload);preferencesReady=true;
    if(ready&&!resetting){refreshView();beginSync()}
    return;
  }
  if(event==='tick'||event==='refreshNow'){beginSync(event==='refreshNow');return}
  if(event==='loggedOut'){
    ServiceDesk.clear();
    Attachments.forget();
    resetting=false;ongoing='';
    if(!sample){SyncPlan.logout(db);persist()}
    refreshView();notify('已清除应用内登录状态，重新连接后恢复同步');return;
  }
  if(!ongoing||resetting||sample)return;
  switch(event){
    case 'syncing':ongoing=payload;Attachments.syncing(payload);if($('#overlay .sources'))connect();else statusUpdate();break;
    case 'synced':
      try{
        const data=JSON.parse(payload);
        if(data.source!==ongoing||!SyncPlan.connected(db).includes(data.source))throw Error();
        const merged=Campus.merge(structuredClone(db),data);
        db=merged;
        Attachments.synced(data.source);
        ServiceDesk.synced(data.source);
        if(data.warning)failures++;else successes++;
      }catch{SyncPlan.failed(db,ongoing,false);failures++}
      persist();break;
    case 'needLogin':case 'syncFailed':
      SyncPlan.failed(db,payload,event==='needLogin');failures++;persist();break;
    case 'syncStopped':case 'syncFinished':
      ongoing='';refreshView();Direct.afterSchoolSync();
      Attachments.afterSchoolSync(event==='syncStopped');
      ServiceDesk.syncEnded();
      if(event==='syncFinished'&&(forcedRun||failures))notify(failures?'有 '+failures+' 个来源未完整更新，请在「数据与设置」查看':'已同步 '+successes+' 个学校来源');
      break;
  }
}
function resetLogin(action,choice=''){
  if(resetting)return;
  ServiceDesk.clear();
  Direct.clearRooms();resetting=true;ongoing='';
  post(action,choice);
  statusUpdate();
}


function persist(){if(!sample&&ready)post('save',JSON.stringify(db))}
function personal(){if(sample){sample=false;db=Campus.fresh();chosen=today();filter='';CampusTools.wipe()}}
function close(){if(!Direct.dismiss())return;Attachments.stop();window.scrollTo(0,0);const o=$('#overlay');o.hidden=true;o.innerHTML='';dialogAction=null}
function modal(html,wide=false){
  Attachments.stop();
  let el=$('#overlay');el.hidden=false;el.innerHTML=`<div role="dialog" aria-modal="true" class="dialog ${wide?'wide':''}">${btn('close',icon('x'),'ib dismiss','','关闭')}${html}</div>`;
  (el.querySelector('input:not([type=checkbox])')||el.querySelector('button')).focus();
}
function ask(t,s,fn,ok='确认',danger=false){
  dialogAction=fn;
  modal(`<h2>${esc(t)}</h2><p>${esc(s)}</p><div class="actions">${btn('close','取消','line')}${btn('ok',ok,danger?'danger':'primary')}</div>`);
}
function navigate(page,f=''){
  ServiceDesk.leave();
  close();active=page;filter=f;if(page==='calendar'&&['exams','almanac'].includes(layout))layout='grid';CampusTools.entered(page);
  render();$('#body').scrollTop=0;
  const learn=db.sync.learn;
  if(['notes','task'].includes(page)&&!sample&&!ongoing&&!resetting&&options.remember&&
    learn?.time&&!learn.signedOut&&!learn.needsLogin&&!options.verification)post('prepareLearnReader');
}
function render(){
  window.scrollTo(0,0);
  agenda=Campus.agenda(db);
  const unread=db.notes.filter(n=>!read(n)).length;
  const sideItem=k=>btn('nav',icon(k,19)+names[k]+(k==='notes'?badge(unread):k==='task'?badge(todo().length):''),'sideitem '+(active===k?'selected':''),k);
  $('#sidebar').innerHTML=`<div class="brand">${logo}<div>THU<span>link</span></div></div>
    <nav>${['home','calendar','task','notes','courses','files'].map(sideItem).join('')}</nav><div class="divider"></div>
    <div class="caption">校园服务</div><nav>${sideItem('library')}${sideItem('services')}${links.map(([key,t,k])=>btn('service',icon(key,18)+t+icon('right',14),'sideitem ext',k)).join('')}</nav>
    <div class="foot">${sideItem('settings')}<button class="status" data-a="nav" data-v="settings"></button></div>`;
  $('header').innerHTML=`<h1>${names[active]}</h1>${sample?btn('connect','示例模式','sample'):''}<div class="spacer"></div>
    ${btn('search',icon('search',17)+'搜索课程、资料、服务<kbd>⌘ K</kbd>','search')}
    ${btn('add',icon('plus',18),'line square','','添加日程或待办  ⌘N')}
    ${btn('connect',icon(sample?'link':'sync',16)+(sample?'连接学校':'同步数据'),'primary')}`;
  $('#body').innerHTML=({home,calendar,task:tasks,notes:inbox,courses,settings,files:CampusTools.files,services:CampusTools.services,library:CampusTools.library})[active]();
  CampusClock.mount($('#body .hero'),refreshTimedView);
  statusUpdate();
}
function home(){
  const d=today(),current=+clock(Date.now()).slice(0,2);
  const greeting=current<6?'夜深了':current<11?'早上好':current<14?'中午好':current<18?'下午好':'晚上好';
  const displayName=(!sample&&!db.sync.learn?.signedOut&&SchoolText.studentName(db.sync.learn?.studentName))||'同学';
  const num=weekNum(d),open=todo(),late=db.tasks.filter(overdue);
  const events=listOn(chosen);
  const rows=open.slice(0,3);
  return `<section class="hero">
    <div class="heroInfo">
    <div class="date">${fmt(d,true)}　星期${weekNames[dow(d)]}${num?' <i></i> 第 '+num+' 周':''}</div>
    <h3 title="${esc(displayName)}">${greeting}，${esc(displayName)}</h3>
    <div class="stats">${btn('nav',`今天有 <b>${listOn(d).length}</b> 项日程`,'','calendar')}<i></i>${btn('nav',`<b>${open.length}</b> 项待办`,'','task')}<i></i>${btn('nav',`<b>${db.notes.filter(n=>!read(n)).length}</b> 条未读通知`,'','notes')}</div>
    </div>
  </section>
  <div class="columns">
    <section class="card daycard">${title('calendar',chosen===d?'今日日程':fmt(chosen)+'日程',nav('calendar','完整课表'))}
    <div class="strip">${ib('move','left','上一周',-7)}${Array.from(weekNames,(name,i)=>{
      const key=add(monday(chosen),i);return btn('day',`<small>${name}</small><b>${+key.slice(-2)}</b>`,(chosen===key?'sel ':'')+(key===d?'current':''),key);
    }).join('')}${ib('move','right','下一周',7)}</div>
    <div class="timeline">${events.length?events.map((e,i)=>eventRow(e,i)).join(''):empty('calendar','这一天没有日程',sample?'选择上方日期查看其他安排':'可同步课表或添加个人日程')}</div></section>
    <div class="stack">
    <section class="card">${title('task','作业待办',nav('task'))}
    ${late.length?btn('late',late.length+' 项已逾期，查看详情 '+icon('right',13),'alert'):''}
    ${rows.length?rows.map(t=>taskRow(t,true)).join(''):empty('check','暂无待办')}</section>
    <section class="card announcements">${title('notes','最新通知',nav('notes'))}
    ${db.notes.length?notes().slice(0,3).map(n=>noteRow(n,true)).join(''):empty('notes','暂无通知')}</section>
    </div>
  </div>`;
}
function weekNum(d){
  const t=db.term;
  return t?.start&&d>=t.start&&d<=(t.end||add(t.start,111))?week(d,t.start):0;
}
function tone(e,i=0){
  let idx=db.courses.findIndex(c=>c.id===e.courseId||c.title===e.title);
  if(idx<0)idx=e.source==='local'?3:e.title.charCodeAt(0)||i;
  return ['violet','blue','amber','rose','teal','peach'][idx%6];
}
function eventRow(e,i){
  const now=Date.now(),live=e.start<=now&&now<e.end;
  return btn('event',`<div class="timing"><b>${e.type==='全天'?'全天':clock(e.start)}</b><small>${e.type==='全天'?'':clock(e.end)}</small></div>
    <div class="track"><i></i></div><div class="lesson"><strong>${esc(e.title)}</strong>
    <small>${icon('pin',14)}${esc(roomLabel(e))}</small></div>
    ${live?chip('进行中','green'):e.end<=now?'<span class="ended">已结束</span>':e.source==='learn'?chip('推算'):''}`,'event '+tone(e,i),e.id);
}
function taskRow(t,compact=false){
  const state=t.state==='graded'?'已批改':t.state==='sent'?'已提交':done(t)?'已完成':overdue(t)?'已逾期':'待完成';
  const local=['file','local','demo'].includes(t.source);
  const due=t.due&&date(t.due)===today(),soon=t.due&&date(t.due)===add(today(),1);
  return `<div class="trow ${done(t)?'complete':''}">${local?btn('toggle',done(t)?icon('check',14):'','checkbox',t.id,done(t)?'恢复待办':'标为完成'):`<span class="sourceIco">${icon(done(t)?'check':'file',17)}</span>`}
    ${btn('task',`<div class="text"><strong>${Attachments.badge(t)}${esc(t.title)}</strong><small>${esc(t.course||'个人待办')}</small></div>
    <div class="meta">${compact?chip((due?'今天 ':soon?'明天 ':'')+(due||soon?clock(t.due):t.due?fmt(t.due):'未定'),due?'red':soon?'orange':'gray'):`<small>${relative(t.due)}</small>${chip(state,done(t)?'green':overdue(t)||due?'red':'purple')}`}</div>`,'row',t.id)}</div>`;
}
function noteRow(n,small=false){
  const when=!n.time?'':date(n.time)===today()?clock(n.time):fmt(n.time);
  return btn('note',`<i class="dot ${read(n)?'muted':''}"></i><div class="text"><strong>${Attachments.badge(n)}${esc(n.title)}</strong>${small?'':`<small>${esc(n.course)}　·　${esc(n.channel||n.kind)}</small>`}</div>${marked(n).star?icon('star',15):''}<small>${when}</small>`,'row notice '+(small?'mini':''),n.id);
}
function tabs(values){
  if(!Object.hasOwn(values,filter))filter=Object.keys(values)[0];
  return `<div class="tabs">${Object.entries(values).map(([k,v])=>btn('filter',v,k===filter?'on':'',k)).join('')}</div>`;
}
function tasks(){
  const late=db.tasks.filter(overdue).sort((a,b)=>b.due-a.due);
  const finished=db.tasks.filter(done).sort((a,b)=>b.due-a.due);
  const bar=tabs({open:'待完成 '+todo().length,late:'已逾期 '+late.length,done:'已完成 '+finished.length,all:'全部'});
  const list={open:todo(),late,done:finished,all:[...todo(),...late,...finished]}[filter];
  return `<div class="tools">${bar}${btn('add','新建待办','line')}</div>
    ${db.sync.learn?.warning?`<p class="warning">${esc(db.sync.learn.warning)}</p>`:''}
    <section class="card listcard">${list.length?list.map(t=>taskRow(t)).join(''):empty('task','这里没有作业或待办','从网络学堂同步作业，或新建本地待办')}</section>`;
}
function inbox(){
  const bar=tabs({all:'全部',unread:'未读',course:'课程公告',campus:'校园事务',star:'已收藏'});
  const list=notes().filter(n=>filter==='all'||filter==='unread'&&!read(n)||filter==='star'&&marked(n).star||filter==='course'&&n.kind==='课程公告'||filter==='campus'&&n.kind==='校园事务');
  return `<div class="tools">${bar}${btn('seen',icon('check',15)+'全部设为已读','line')}</div><section class="card listcard">${list.length?list.map(n=>noteRow(n)).join(''):empty('notes','这里没有通知')}</section>`;
}
function courses(){
  return `<div class="tools"><h2>本学期 · ${db.courses.length} 门课</h2><div class="deskLinks">${btn('nav','作业待办','more','task')}${btn('nav','课程资料','more','files')}${btn('deskSite','学堂原页','line','learn')}</div></div>
    ${db.term?.start?'<p class="deskTerm">'+fmt(db.term.start,true)+' — '+fmt(db.term.end||add(db.term.start,111),true)+'</p>':''}
    <div class="coursegrid">${db.courses.map((c,i)=>btn('course',`<div class="symbol">${icon(['code','book','grid','file','courses','learn'][i%6],23)}</div><h2>${esc(c.title)}</h2><small>${esc(c.teacher||'任课教师待确认')}</small><div>${db.tasks.filter(t=>t.courseId===c.id&&!done(t)&&!overdue(t)).length} 项待办　 ·　${db.notes.filter(n=>n.courseId===c.id).length} 条公告 ${icon('right',15)}</div>`,'card course '+tone(c,i),c.id)).join('')}</div>${db.courses.length?'':empty('courses','还没有课程','连接网络学堂读取本学期的课程列表')}`;
}
function roomLabel(e){
  if(e.chosenRoom)return '我的考场 · '+e.chosenRoom;
  if(e.rooms?.length>1)return e.rooms.length+' 个考场，待确认';
  return e.location||(Campus.isExam(e)?'考场待公布':e.academic||e.type||'地点待定');
}
function calendarSync(){
  const info=db.sync.registrar;
  const connected=info&&!info.signedOut&&!sample;
  const label=!connected?'连接教学日历':info.needsLogin?'重新连接':info.time?'同步课表':'读取课表';
  const stamp=info?.time?(info.error?'上次同步失败，显示 ':'上次更新 ')+time(info.time)+(info.error?' 的记录':''):'读取个人课程、调课、考试与校历';
  const range=info?.requestedRanges||[];
  const period=range.length?'　·　'+fmt(range[0][0])+' – '+fmt(range.at(-1)[1]):'';
  return `<div class="calendarSync"><small>${icon('calendar',15)}${esc(stamp+period)}</small>
    <div class="pager">${btn('sync','课表设置','more','registrar')}
      ${btn(connected?'connectFeed':'sync',icon('sync',15)+label,'line refreshCalendar','registrar')}</div></div>`;
}
function examList(){
  const entries=agenda.filter(Campus.isExam);
  const pending=entries.filter(e=>e.end>=Date.now()),past=entries.filter(e=>e.end<Date.now()).reverse();
  const section=(name,list)=>list.length?`<section class="card examList">${title('calendar',name+' · '+list.length+' 场')}
    ${list.map(e=>btn('event',`<div class="examDate"><b>${fmt(e.start)}</b><small>${date(e.start).slice(0,4)} · 周${weekNames[dow(date(e.start))]}</small></div>
      <div class="text"><strong>${esc(e.title)}</strong><small>${esc(roomLabel(e))}</small></div>
      ${e.rooms?.length>1?chip(e.chosenRoom?'已标记':'查看考场',e.chosenRoom?'green':'purple'):''}
      <span class="examTime">${clock(e.start)} – ${clock(e.end)}</span>${icon('right',16)}`,'row',e.id)).join('')}</section>`:'';
  return `<div class="tools"><h2>考试安排</h2>${calendarLayout()}</div>${calendarSync()}
    ${entries.some(e=>e.rooms?.length>1)?`<div class="infobar">${icon('info',16)}同一场考试只列一次。学校列出多个考场时，请按个人考试通知核对，再在详情里标记自己的考场。</div>`:''}
    ${section('即将到来',pending)||`<section class="card examList">${empty('calendar','暂无即将到来的考试','请同步覆盖考试周的教学日历，或在教务系统核对')}</section>`}
    ${section('已结束',past)}`;
}
function spanLabel(e){
  const last=e.end-1;
  return fmt(e.start,true)+(date(e.start)!==date(last)?' – '+fmt(last,date(e.start).slice(0,4)!==date(last).slice(0,4)):'');
}
function almanac(){
  const items=agenda.filter(e=>e.academic||e.source==='registrar'&&/调课|停课|补课/.test(e.type));
  const section=(heading,rows)=>rows.length?`<section class="card examList">${title('calendar',heading)}
    ${rows.map(e=>btn('event',`${chip(e.academic||e.type,/放假|节日/.test(e.academic)?'green':'purple')}
      <div class="text"><strong>${esc(e.title)}</strong><small>${esc(origin[e.source])}${e.matched?' · 已对照教学日历':''}${e.text?'　·　'+esc(e.text):''}</small></div>
      <span class="examTime">${spanLabel(e)}</span>${icon('right',16)}`,'row',e.id)).join('')}</section>`:'';
  return `<div class="tools"><h2>校历与调课</h2>${btn('deskSite','校历原页','more','year')}${calendarLayout()}</div>${calendarSync()}
    ${section('近期安排',items.filter(e=>e.end>Date.now()))}
    ${section('已结束',items.filter(e=>e.end<=Date.now()).reverse())}
    ${items.length?'':empty('calendar','暂无校历安排','同步教学日历后，在这里查看节假日、停课与调课。')}`;
}
function calendarLayout(){
  return `<div class="tabs">${btn('layout',icon('grid',16)+'周视图',layout==='grid'?'on':'','grid')}${btn('layout',icon('list',16)+'列表',layout==='list'?'on':'','list')}${btn('layout','考试',layout==='exams'?'on':'','exams')}${btn('layout','校历',layout==='almanac'?'on':'','almanac')}</div>`;
}
function calendar(){
  if(layout==='exams')return examList();
  if(layout==='almanac')return almanac();
  const first=monday(chosen),dates=Array.from(weekNames,(_,i)=>add(first,i));
  const current=weekNum(chosen);
  const items=dates.map(listOn);
  const tools=`<div class="tools weekTools"><div class="pager">${ib('move','left','上一周',-7)}<strong>${fmt(first)} — ${fmt(dates[6])}</strong>${ib('move','right','下一周',7)}${btn('today','本周','line')}${current?chip('第 '+current+' 周'):''}</div>
  <div class="pager"><input id="jump" aria-label="选择日期" type="date" value="${chosen}">${calendarLayout()}</div></div>`;
  let body='';
  if(layout==='list'){
    body=items.map((rows,i)=>`<section class="card listday"><h2>星期${weekNames[i]}　${fmt(dates[i])}</h2>${rows.length?rows.map((e,j)=>eventRow(e,j)).join(''):'<small>无安排</small>'}</section>`).join('');
  }else{
    const hours=items.flat().filter(e=>e.type!=='全天');
    const start=Math.min(8,...hours.map(e=>+clock(e.start).slice(0,2)));
    const end=hours.some(e=>date(e.end)!==date(e.start))?24:Math.max(22,...hours.map(e=>Math.ceil((e.end-at(date(e.end)))/3600000)));
    const px=Math.min(58,Math.max(44,Math.floor((innerHeight-232)/(end-start))));
    body=`<section class="card week"><div class="weekhead"><span>北京时间</span>${dates.map((d,i)=>btn('viewday',`周${weekNames[i]} <b>${+d.slice(-2)}</b>`,d===today()?'current':'',d)).join('')}</div>
    ${items.flat().some(e=>e.type==='全天')?`<div class="allDay"><small>全天</small>${items.map(list=>'<div>'+list.filter(e=>e.type==='全天').map(e=>btn('event',esc(e.title),'tag '+(/放假|节日/.test(e.academic)?'green':'purple'),e.id,e.title)).join('')+'</div>').join('')}</div>`:''}
    <div class="weekgrid" style="--hour:${px}px;height:${(end-start)*px}px"><div>${Array.from({length:end-start},(_,i)=>`<small>${pad(start+i)}:00</small>`).join('')}</div>${items.map((list,i)=>{
      let base=at(dates[i])+start*3600000;
      let map=list.filter(e=>e.type!=='全天').map(e=>({e,top:Math.max(0,(e.start-base)/3600000*px),bottom:Math.min((end-start)*px,(e.end-base)/3600000*px)}));
      let groups=[];
      for(const e of map){
        e.bottom=Math.max(e.bottom,e.top+26);
        let g=groups.at(-1);
        if(!g||g.end<=e.top){g={end:e.bottom,lanes:[],items:[]};groups.push(g)}
        let col=g.lanes.findIndex(x=>x<=e.top);
        if(col<0)col=g.lanes.length;
        g.lanes[col]=e.bottom;e.col=col;g.items.push(e);g.end=Math.max(g.end,e.bottom);
      }
      return `<div class="col ${dates[i]===today()?'today':''}">${groups.map(g=>g.items.map(({e,col,top,bottom})=>{
        const w=100/g.lanes.length,h=Math.min(bottom-top-2,(end-start)*px-top);
        return `<button class="block ${tone(e,i)}" style="top:${top}px;height:${Math.max(15,h)}px;left:calc(${w*col}% + 2px);width:calc(${w}% - 4px)" data-a="event" data-v="${esc(e.id)}" title="${esc(e.title+'  '+clock(e.start)+'–'+clock(e.end)+'  '+roomLabel(e))}"><b>${Campus.isExam(e)?'考试 · ':e.type==='调课'?'调课 · ':''}${esc(e.title)}</b>${h>39?'<small>'+clock(e.start)+'–'+clock(e.end)+'</small>':''}${h>60?'<small>'+esc(roomLabel(e))+'</small>':''}</button>`
      }).join('')).join('')}</div>`;
    }).join('')}</div></section>`;
  }
  const synced=db.sync.registrar;
  const within=dates.some(d=>Academic.inRange(d,synced?.requestedRanges));
  const hint=items.flat().some(e=>e.source==='learn')?'本周部分日期尚无个人教学日历，含按周次推算的课程。':
    within&&synced?.warning&&dates.some(d=>Academic.inRange(d,synced.requestedRanges)&&!Academic.inRange(d,db.ranges))?
    '本周部分日期的课表未能完整核实，已保留旧记录，不补入推算课程。':items.flat().length?'':'本周未读到安排。';
  return tools+calendarSync()+(hint?`<div class="infobar">${icon('info',16)}${hint}</div>`:'')+body;
}
function schoolEntry(){
  const readyCount=SyncPlan.keys.filter(k=>db.sync[k]?.time&&!db.sync[k]?.needsLogin&&!db.sync[k]?.signedOut).length;
  const enrolled=SyncPlan.keys.every(k=>db.sync[k]?.unified&&!db.sync[k]?.signedOut);
  const canVerify=!!options.verification;
  const caption=canVerify?'继续验证':enrolled?'同步全部':'登录并同步';
  const detail=enrolled?'已连接 '+readyCount+' / 5 个来源。'+(options.minutes?'每 '+options.minutes+' 分钟自动更新。':'自动同步已关闭。'):
    '一次连接学堂、门户、课表、座位和研读间，读取结果自动保存到本机。';
  return `<section class="schoolAccount"><div class="accountTop"><div><strong>清华统一登录</strong>
    <small>${esc(detail)}</small></div>
    <button class="primary joinSchool" data-a="${canVerify?'continueVerification':'connectSchool'}" ${ongoing?'disabled':''}>${icon(ongoing?'sync':'link',15)}${ongoing?'正在同步':caption}</button></div>
    <div class="accountFoot"><small class="joinState">${esc(ongoing?syncLabel():options.login==='enabled'?'已开启钥匙串续登':options.remember?'保留本机登录状态':'仅本次登录')}</small>
    <div>${options.remember&&options.login==='off'?btn('setupLogin','设置自动续登','more'):''}${btn('schoolIdentity','管理学校账号'+icon('right',13),'more')}</div></div></section>`;
}
function sources(){
  const data=[['learn','learn','网络学堂','姓名、课程、作业、公告及资料'],['info','portal','信息门户','校内通知与办事时间'],['registrar','calendar','教学日历','课表、调课与考试'],['seats','chair','图书馆座位','座位预约与签到状态'],['rooms','building','图书馆研读间','未来七天的预约与时段']];
  return data.map(([k,ico,t,s])=>{
    const last=db.sync[k],inProgress=ongoing===k;
    const warning=last?.needsLogin&&SyncPlan.recoverable(k,options.login,last)?
      (options.minutes?'等待恢复登录，THUlink 会定时检查。':'等待恢复登录，已有数据仍可用。'):last?.error||last?.warning;
    const sub=inProgress?'正在读取…':last?.time?fmt(last.time,true)+' '+clock(last.time)+' 更新':s;
    const direct=SyncPlan.library(k)||last?.unified&&k!=='registrar';
    const label=inProgress?'同步中':k==='registrar'?'设置课表':last?.needsLogin||last?.signedOut?'重新连接':last?.time?(direct?'更新':'重新读取'):'连接';
    return `<div class="source" data-feed="${k}"><div class="symbol">${icon(ico,20)}</div><div class="text"><strong>${t}</strong><small>${sub}</small>${warning&&!inProgress?`<p class="warning">${esc(warning)}</p>`:''}</div>${btn(direct?'connectFeed':'sync',label,'line',k)}</div>`;
  }).join('');
}
function connect(){
  modal(`<h2>${sample?'连接学校':'同步数据'}</h2>${schoolEntry()}
   ${loginAdvice()?`<div class="reconnect"><small>${esc(loginAdvice())}</small>${options.verification?'':recoveryButton()}</div>`:''}
   <div class="sources">${sources()}</div>
   <div class="actions apart">${btn('import',icon('down',16)+'导入 .ics','line')}${btn('nav','数据与设置 '+icon('right',15),'more','settings')}</div>`,true);
  statusUpdate();
}
function settings(){
  return `${schoolEntry()}${syncPreferences()}<section class="card preferences">${title('link','学校数据源')}${sources()}
    <div class="prefs"><p>退出登录将停止所有学校来源的同步，保留离线记录。更换账号前请清空本机数据。</p>${btn('logout','退出学校登录','line')}</div></section>
    <section class="card preferences">${title('folder','个人数据')}
    <div class="prefs"><div><strong>本地日历</strong><p>支持常见 .ics 课程和待办。导出包括全部日程，以及未完成待办的截止时间。</p></div><div class="pager">${btn('import','导入 .ics','line')}${btn('export','导出 .ics','line')}</div></div>
    ${db.sync.file?`<div class="prefs"><p>最近导入　${time(db.sync.file.time)}</p>${btn('unimport','移除日历导入项','line')}</div>`:''}
    <div class="prefs"><div><strong>${sample?'示例模式':'本机存储'}</strong><p>${sample?'示例仅供预览，退出后可从空白空间开始。':'缓存以未加密的 JSON 文件保存在当前 Mac 用户的应用支持目录，清空后无法恢复。'}</p></div>${sample?btn('start','退出示例','line'):btn('erase','清空本机数据','line redtext')}</div></section>
    <section class="card preferences"><h2>THUlink　<small>1.9.4 · 非官方客户端</small></h2><p>校园时间均为北京时间。可随时关闭自动同步。自动同步仅做读取。个人作业、座位和单人研读间预约均可在 THUlink 内核对后办理，收藏和手动标记仅在本机生效。打开公告读取附件时，学校可能记录已读。具体安排以学校系统为准。</p></section>`;
}
function registrar(){
  const base=db.term?.start||add(monday(chosen),-21),end=db.term?.end||add(base,125);
  const previous=db.sync.registrar;
  const route=previous&&!previous.learnCalendar?(previous.vpn===false?'direct':'vpn'):'learn';
  modal(`<h2>同步教学日历</h2><p>从学校读取个人课表、调课、考试和校历。已同步区间不补入按周次推算的课程。登录后点击「读取到 THUlink」，核对后再保存。一次最多读取 210 天。</p><form id="reg">
    <div class="fields"><label>学生身份<select name="role"><option value="bks">本科生</option><option value="yjs" ${db.role==='yjs'?'selected':''}>研究生</option></select></label>
    <label>访问方式<select name="route"><option value="learn">网络学堂（推荐）</option><option value="direct" ${route==='direct'?'selected':''}>信息门户</option><option value="vpn" ${route==='vpn'?'selected':''}>学校 WebVPN</option></select></label></div>
    <div class="fields"><label>开始日期<input name="start" type="date" required value="${base}"></label><label>结束日期<input name="end" type="date" required value="${end}"></label></div>
    <div class="actions"><button class="primary">打开教学日历</button></div></form>`);
}
function prose(e){
  const text=esc(e.text);
  // Respect paragraph spacing without adding a full blank line at every break.
  if(e.source==='learn'||e.source==='info'){
    return '<div class="prose schoolProse">'+text.split(/\n{2,}/).map(p=>'<div>'+p+'</div>').join('')+'</div>';
  }
  return '<div class="prose">'+text+'</div>';
}
function detail(kind,id){
  const entry=({task:db.tasks,note:db.notes,event:agenda,course:db.courses})[kind].find(x=>x.id===id);
  if(!entry)return;
  const e=entry;let html='',buttons='';
  if(kind==='note'){
    db.marks[id]={...marked(e),read:true};persist();render();
    html=`<p>${esc(e.course)}　${esc(e.author||e.channel)}　${time(e.time)}</p>`;
    buttons+=btn('star',icon('star',15)+(marked(e).star?'取消收藏':'收藏'),'line',id)+btn('unread','设为未读','line',id);
  }
  if(kind==='task'){
    html=`<p>${esc(e.course)}　·　${({todo:overdue(e)?'已逾期':'待完成',sent:'已提交',graded:'已批改',done:'已完成'})[e.state]}</p>
    <div class="infobar">${icon('clock',17)}截止时间　${e.due?fmt(e.due,true)+' '+clock(e.due):'待确认'}</div>${e.late?'<p>补交截止　'+time(e.late)+'</p>':''}`;
    if(e.source==='learn'){
      const facts=[e.group?'小组作业':'',e.offline?'线下提交':'',e.submitted?'提交于 '+time(e.submitted):'',e.graded?'批改于 '+time(e.graded):'',
        Number.isFinite(e.score)?'学堂评分 '+e.score:''].filter(Boolean);
      if(facts.length)html+='<p>'+esc(facts.join('　·　'))+'</p>';
      if(!e.offline&&e.state==='todo'){
        const prompt=overdue(e)?e.late&&e.late>Date.now()?'学堂补交 ↗':'查看学堂要求 ↗':e.group?'小组提交 ↗':!e.due?'学堂提交 ↗':'提交作业';
        buttons+=btn('homeworkDetail',icon('file',16)+'学堂原页','line',id)+btn('homework',icon('cloud',16)+prompt,'primary',id);
      }else if(!e.offline&&e.state==='sent')buttons+=btn('homework','学堂重交选项 ↗','line',id);
      else if(e.offline&&!done(e))buttons+=btn('homeworkDetail',icon('file',16)+'学堂原页','primary',id);
    }
    if(e.source!=='learn')buttons+=btn('toggle',done(e)?'恢复待办':'标为完成','primary',id);
  }
  if(kind==='event'){
    html=`<p>${fmt(e.start,true)}　星期${weekNames[dow(date(e.start))]}</p><div class="facts">${icon('clock',16)}${e.type==='全天'?'全天':clock(e.start)+' — '+(date(e.end)!==date(e.start)?fmt(e.end)+' ':'')+clock(e.end)} ${e.location?icon('pin',16)+esc(e.location):''}</div>`;
    if(e.academic)html=`<p>${spanLabel(e)}</p>${chip(e.academic,'green')}${e.matched?'　已对照个人教学日历':''}`;
    if(e.rooms?.length>1){
      html=`<p>${fmt(e.start,true)}　星期${weekNames[dow(date(e.start))]}　${clock(e.start)} – ${clock(e.end)}</p>
        <h4>学校列出的 ${e.rooms.length} 个考场</h4>
        <p>请按学校的个人考试通知选择。标记只保存在这台 Mac 上，学校的分配不会改变。</p>
        <div class="examRooms">${e.rooms.map((r,i)=>btn('markRoom',icon(r===e.chosenRoom?'check':'pin',16)+esc(r)+(r===e.chosenRoom?'<small>已标记</small>':''),r===e.chosenRoom?'selected':'',i)).join('')}</div>`;
      if(e.chosenRoom)buttons+=btn('markRoom','清除标记','line',-1);
    }
    if(e.academic||e.rooms||e.type==='调课')buttons+=btn('showWeek','查看当周课表','line',date(e.start));
    if(e.source==='learn')html+='<p>依据网络学堂的常规上课时间推算。调课以教务系统为准。</p>';
    const course=db.courses.find(c=>c.id===e.courseId||c.title===e.title);
    if(course)buttons+=btn('course','查看课程','line',course.id);
  }
  if(kind==='course'){
    const related=t=>t.courseId===id;
    const cs=agenda.filter(x=>(related(x)||x.title===e.title)&&x.end>Date.now()).slice(0,3);
    const hw=db.tasks.filter(related),messages=notes().filter(related);
    buttons+=btn('courseFiles',icon('files',16)+'课程资料 '+db.files.filter(related).length,'line',id);
    html=`<p>${esc(e.teacher)}　${esc(e.meetings?.join('；'))}</p><div class="related">${cs.length?'<h4>近期日程</h4>'+cs.map(x=>btn('event',esc(relative(x.start)+'　'+(x.location||''))+icon('right',15),'row',x.id)).join(''):''}
    <h4>课程作业</h4>${hw.map(t=>taskRow(t)).join('')||'<small>暂无作业</small>'}<h4>课程公告</h4>${messages.map(t=>noteRow(t,true)).join('')||'<small>暂无公告</small>'}</div>`;
  }
  const withFiles=(kind==='note'||kind==='task')&&Attachments.target(e);
  if(withFiles)html+='<div id="detailBody"></div><section id="attachments" aria-label="附件" aria-live="polite"></section>';
  else if(e.text){
    if(e.cachedText)html+='<p class="warning">正文沿用上次读取的内容，请在学校页面核对最新要求。</p>';
    html+=prose(e);
  }
  else if(kind==='note'||kind==='task'&&e.source==='learn')html+='<p>请在学校页面查看正文。</p>';
  if(e.source==='local')buttons+=btn('remove','删除','line redtext',id)+btn('edit','编辑','line',id);
  if(e.href&&!(kind==='task'&&e.source==='learn'&&e.state==='todo'))
    buttons+=btn('detail',icon('arrow',16)+(kind==='task'?done(e)?'查看提交与批改':'学堂详情':'打开学校页面'),'primary',e.href);
  if(e.source==='demo')buttons+=btn('connect','连接学校','line');
  modal(`${chip(origin[e.source])}<h2 class="subject">${esc(e.title)}</h2>${html}<div class="actions">${buttons}</div>`,true);
  if(e.rooms?.length>1)$('#overlay .dialog').dataset.exam=e.id;
  if(withFiles)Attachments.mount(e);
}
function editor(e={}){
  const isTask=e.start?false:e.due?true:active!=='calendar';
  const d=e.start||e.due?date(e.start||e.due):chosen;
  modal(`<h2>${e.id?'编辑':'新建'}个人事项</h2><p>${sample?'保存时将退出示例模式，示例不会写入个人数据。':'只在本机保存，不会写入学校系统。'}</p>
  <form id="item" data-id="${esc(e.id)}">
  <div class="fields"><label>类型<select name="kind" ${e.id?'disabled':''}><option value="task">待办</option><option value="event" ${isTask?'':'selected'}>日程</option></select></label><label>日期<input name="date" required type="date" value="${d}"></label></div>
  <label>标题<input required name="title" maxlength="140" value="${esc(e.title)}" placeholder="输入事项名称"></label>
  <div class="fields"><label id="timeLabel"><span>${isTask?'截止时间':'开始时间'}</span><input type="time" name="time" required value="${e.start||e.due?clock(e.start||e.due):isTask?'23:59':'08:00'}"></label><label id="endLabel" ${isTask?'hidden':''}>结束时间<input type="time" name="end" required value="${e.end?clock(e.end):'09:35'}"></label>
  <label><span id="where">${isTask?'课程':'地点'}</span><input name="where" value="${esc(e.location||e.course)}" maxlength="100" placeholder="选填"></label></div>
  <label>备注<textarea name="text" rows="3" maxlength="5000">${esc(e.text)}</textarea></label>
  <div class="actions">${btn('close','取消','line')}<button class="primary">保存</button></div></form>`);
  $('[name=title]').focus();
}
function search(){
  modal(`<h2>搜索</h2><input id="query" autocomplete="off" placeholder="课程、作业、资料、通知或校园服务"><div id="hits"></div>`,true);
  results('');
}
function results(q){
  const groups=[['course','课程',db.courses],['task','作业与待办',db.tasks],['note','通知',notes()],['event','日程',agenda],...CampusTools.searchSources()];
  q=q.trim().toLowerCase();
  $('#hits').innerHTML=groups.map(([k,name,list])=>{
    const found=list.filter(e=>[e.title,e.course,e.text,e.teacher,e.location,e.rooms?.join(' '),e.channel,e.folder,e.author].join(' ').toLowerCase().includes(q));
    return found.length?`<h4>${name} · ${found.length}</h4>${found.slice(0,q?100:3).map(e=>btn(k,`<strong>${esc(e.title)}</strong><small>${esc(e.start?time(e.start):e.course||e.teacher)}</small>`,'row',e.id)).join('')}`:'';
  }).join('')||empty('search','没有匹配结果');
}
function refresh(){close();persist();render()}
function accept(p){
  const summary=[['courses',' 门课程'],['events',' 项日程'],['tasks',' 项作业与待办'],['notes',' 条通知'],['files',' 份资料'],['activities',' 条课程互动'],['deadlines',' 项办事时间'],['bookings',' 条预约记录']].filter(([k])=>p[k]).map(([k,t])=>p[k].length+t).join('，');
  ask('确认导入 · '+origin[p.source],summary+'。'+(p.warning||'')+(p.source==='file'?'同一日历标识的记录会更新。':p.source==='registrar'?'将更新已读取日期内的教务日历。':'将替换此来源之前的列表。')+(sample?'示例数据将退出。':''),()=>{
    ServiceDesk.clear();
    personal();Campus.merge(db,p);
    active=p.source==='seats'?'library':p.source==='info'?'notes':p.source==='registrar'||p.source==='file'&&p.events?.length?'calendar':'home';
    if(active==='calendar'&&['exams','almanac'].includes(layout))layout='grid';
    if(active==='calendar'&&p.events.length&&!p.events.some(x=>monday(date(x.start))===monday(today())))chosen=date((p.events.find(x=>x.end>Date.now())||p.events[0]).start);
    filter=p.source==='seats'?'mine':'';refresh();$('#body').scrollTop=0;notify('已更新 · '+summary);
    if(options.minutes&&options.remember&&SyncPlan.recoverable(p.source,options.login,db.sync[p.source]))beginSync(true,'expired');
  },'保存到本机');
}
window.receive=(event,payload)=>{
  try{
    if(['preferences','loggedOut','tick','refreshNow','syncing','synced','syncStopped','syncFinished','needLogin','syncFailed'].includes(event)){
      refreshEvent(event,payload);return;
    }
    switch(event){
      case 'transfer':$('#transfer').hidden=false;$('#transfer').innerHTML='<span>'+esc(payload)+'</span>'+btn('stopTransfer','取消下载','more');break;
      case 'transferEnd':$('#transfer').hidden=true;notify(payload);break;
      case 'direct':Direct.receive(JSON.parse(payload));break;
      case 'workFile':Direct.fileSelected(JSON.parse(payload));break;
      case 'authReturn':Direct.authReturn();break;
      case 'verifiedSource':{
        const data=JSON.parse(payload);
        if(sample||resetting||!SyncPlan.connected(db).includes(data.source))break;
        db=Campus.merge(structuredClone(db),data);
        persist();refreshView();
        Attachments.synced(data.source);
        Attachments.afterSchoolSync(false);
        notify('学校验证已完成，已更新'+origin[data.source]);
        if(options.minutes&&options.remember)beginSync(true,'expired');
        break;
      }
      case 'schoolLogin':{
        const update=JSON.parse(payload);
        Object.assign(options,{login:update.state,issue:update.issue||'',pending:update.pending||'',verification:update.verification||''});
        Attachments.loginChanged();
        if(ready&&!resetting&&!ongoing){if(active==='settings'||$('#overlay .sources'))refreshView();else statusUpdate()}
        if(update.retry&&options.login==='enabled')beginSync(true,'renew');
        else if(update.recover&&options.minutes&&options.login==='enabled')beginSync(true,'expired');
        break;
      }
      case 'attachments':Attachments.receive(JSON.parse(payload));break;
      case 'learnReady':Attachments.learnReady();break;
      case 'attachmentExpired':Attachments.expired(payload);break;
      case 'hallProgress':ServiceDesk.progress(JSON.parse(payload));break;
      case 'classroomPortalReady':ServiceDesk.portalReady(payload);break;
      case 'hallResult':ServiceDesk.receive(JSON.parse(payload));break;
      case 'hallReturn':ServiceDesk.returned(payload);break;
      case 'catalog':CampusTools.setCatalog(JSON.parse(payload));if(ready&&active==='services')render();break;
      case 'spaces':CampusTools.showSpots(payload);break;
      case 'seatMap':SeatMap.receive(JSON.parse(payload));break;
      case 'availability':CampusTools.availability(payload);break;
      case 'overviewError':CampusTools.availability('',true);break;
      case 'recheck':
        if(ready&&!sample&&SyncPlan.connected(db).includes(payload))beginSync(true,payload);
        break;
      case 'loaded':
        if(payload){db=Campus.restore(JSON.parse(payload));sample=false}
        else db=Campus.demo();
        ready=true;render();beginSync();break;
      case 'loadError':throw Error('本机数据暂时无法读取');
      case 'settings':if(!Direct.isOpen())navigate('settings');break;
      case 'result':accept(JSON.parse(payload));break;
      case 'import':accept(CalendarFile.parse(payload));break;
      case 'error':resetting=false;statusUpdate();notify(payload);break;
      case 'erased':Attachments.forget();CampusTools.wipe();resetting=false;ongoing='';sample=false;db=Campus.fresh();chosen=today();navigate('home');notify('已清空本机数据');break;
      default:notify(payload);
    }
  }catch(e){
    if(!ready){$('#body').innerHTML=empty('info','无法读取本机数据，已停止写入','请保留原文件并检查应用支持目录中的 campus.json')}
    notify(e.message);
  }
};
document.addEventListener('click',ev=>{
  if(ev.target===$('#overlay')){close();return}
  const el=ev.target.closest('button[data-a]');if(!el)return;
  const {a,v}=el.dataset;
  if(resetting)return notify('正在清除登录状态，请稍候');
  if(a==='stopTransfer'){post('stopTransfer');return}
  if(!$('#transfer').hidden&&a!=='close'){notify('请等待当前下载完成，或先取消下载。');return}
  if(Direct.handle(a,v))return;
  if(Direct.isOpen()&&a!=='close')return;
  if(ServiceDesk.handle(a,v))return;
  switch(a){
    case 'attachmentRefresh':Attachments.load();break;
    case 'attachmentLogin':Attachments.load(true);break;
    case 'downloadAttachment':Attachments.download(v);break;
    case 'nav':if(v==='home')chosen=today();navigate(v);break;
    case 'connect':connect();break;
    case 'connectSchool':connectSchool();break;
    case 'schoolIdentity':if(!ongoing)post('schoolIdentity');break;
    case 'connectFeed':connectSchool([v]);break;
    case 'sync':
      if(v==='registrar')registrar();
      else post('connect',v);
      break;
    case 'refreshAll':if(!ongoing)beginSync(true);break;
    case 'refreshOne':if(!ongoing)beginSync(true,v);else notify('正在同步，请稍候');break;
    case 'setupLogin':post('setupLogin');break;
    case 'continueVerification':if(!ongoing)post('continueVerification');break;
    case 'resumeLogin':if(!ongoing)post('resumeLogin');break;
    case 'forgetLogin':ask('删除钥匙串中的 THUlink 密码？','将关闭自动续登并移除 THUlink 存储的账号和密码。现有学校登录状态和本地数据会保留。',()=>post('forgetLogin'),'删除密码',true);break;
    case 'logout':ask('退出学校登录？','将清除 THUlink 保存的登录状态、姓名和钥匙串凭据，保留已有课程和作业。下次同步需要重新连接。',()=>resetLogin('logout'),'退出登录');break;
    case 'start':personal();refresh();navigate('home');break;
    case 'unimport':ask('移除日历导入项？','仅移除从 .ics 文件导入的记录，原文件不变。',()=>{
      for(const k of ['tasks','events'])db[k]=db[k].filter(e=>e.source!=='file');
      delete db.sync.file;refresh();
    },'移除',true);break;
    case 'erase':ask('清空本机全部数据？','将删除应用内缓存、钥匙串中的 THUlink 凭据、个人事项和本地标记并退出学校登录。不会删除学校网站上的数据。',()=>resetLogin('erase'),'清空',true);break;
    case 'detail':post(a,v);break;
    case 'import':post('import');break;
    case 'export':
      if(!agenda.length&&!db.tasks.some(t=>!done(t)&&t.due))return notify('暂无可导出的日程');
      post('export',CalendarFile.encode(agenda,db.tasks));break;
    case 'ok':{const fn=dialogAction;close();fn?.();break}
    case 'filter':filter=v;render();break;
    case 'layout':layout=v;render();$('#body').scrollTop=0;break;
    case 'late':navigate('task','late');break;
    case 'move':chosen=add(chosen,+v);render();break;
    case 'day':chosen=v;render();break;
    case 'markRoom':{
      const id=$('#overlay .dialog')?.dataset.exam;
      const exam=agenda.find(e=>e.id===id&&e.rooms?.length>1);
      if(!exam||(+v!==-1&&!exam.rooms[+v]))break;
      db.marks[id]={...marked(exam),room:exam.rooms[+v]||''};
      persist();render();detail('event',id);break;
    }
    case 'showWeek':chosen=v;layout='grid';navigate('calendar');break;
    case 'viewday':chosen=v;navigate('home');break;
    case 'today':chosen=today();render();break;
    case 'close':close();break;
    case 'add':editor();break;
    case 'search':search();break;
    case 'task':case 'event':case 'note':case 'course':detail(a,v);break;
    case 'edit':editor([...db.events,...db.tasks].find(e=>e.id===v));break;
    case 'remove':ask('删除这条个人事项？','删除后无法恢复。',()=>{for(const k of ['events','tasks'])db[k]=db[k].filter(e=>e.id!==v);refresh()},'删除',true);break;
    case 'toggle':{
      const t=db.tasks.find(x=>x.id===v);if(!t||t.source==='learn')return;
      t.state=done(t)?'todo':'done';refresh();notify(done(t)?'已完成，可在「已完成」中恢复':'已恢复为待办');break;
    }
    case 'seen':for(const n of db.notes)db.marks[n.id]={...marked(n),read:true};refresh();notify('已在本机标记全部通知为已读');break;
    case 'star':db.marks[v]={...db.marks[v],star:!db.marks[v]?.star};persist();render();detail('note',v);break;
    case 'unread':db.marks[v]={...db.marks[v],read:false};refresh();break;
    default:CampusTools.handle(a,v);
  }
});
document.addEventListener('input',e=>{if(e.target.id==='query')results(e.target.value)});
document.addEventListener('change',e=>{
  if(e.target.id==='frequency'&&!resetting){
    post('interval',e.target.value);return;
  }
  if(e.target.id==='remember'){
    const enable=e.target.checked;
    e.target.checked=options.remember;
    if(resetting)return;
    const action=()=>resetLogin('remember',enable?'yes':'no');
    ask(enable?'开启登录状态保存？':'关闭登录状态保存？','切换时将清除 THUlink 当前的登录状态和钥匙串中的 THUlink 凭据。已保存的课程和作业不会删除，下一次需要重新登录。',action,'继续');
    return;
  }
  if(e.target.id==='jump'&&e.target.value){chosen=e.target.value;render()}
  if(e.target.name==='kind'){
    const isTask=e.target.value==='task';
    $('#timeLabel span').textContent=isTask?'截止时间':'开始时间';
    $('#timeLabel input').value=isTask?'23:59':'08:00';
    $('#endLabel').hidden=isTask;$('#where').textContent=isTask?'课程':'地点';
  }
});
document.addEventListener('submit',ev=>{
  ev.preventDefault();
  const form=ev.target,f=Object.fromEntries(new FormData(form));
  if(form.id==='reg'){
    const n=(at(f.end)-at(f.start))/day;
    if(!Number.isFinite(n)||n<0||n>=210)return notify('请选择 1 至 210 天的有效日期范围');
    let ranges=[];for(let i=0;i<=n;i+=21)ranges.push([add(f.start,i),add(f.start,Math.min(n,i+20))]);
    post('connect','registrar',{role:f.role,vpn:f.route==='vpn',learnCalendar:f.route==='learn',ranges});return;
  }
  if(form.id!=='item')return;
  if(!f.title.trim())return notify('请填写标题');
  const start=at(f.date,f.time),end=at(f.date,f.end),isEvent=form.elements.kind.value==='event';
  if(!Number.isFinite(start)||isEvent&&!(end>start))return notify('请检查日期和起止时间');
  const record={id:form.dataset.id||'local:'+crypto.randomUUID(),source:'local',title:f.title.trim(),text:f.text.trim()};
  personal();
  const key=isEvent?'events':'tasks',old=db[key].find(e=>e.id===record.id);
  Object.assign(record,isEvent?{start,end,location:f.where,type:'个人日程'}:{state:old?.state||'todo',due:start,course:f.where||'个人待办'});
  db[key]=Campus.unique([...db[key],record]);chosen=f.date;
  refresh();navigate(isEvent?'calendar':'task',isEvent?'':done(record)?'done':overdue(record)?'late':'open');
  notify('已保存到本机');
});
document.addEventListener('keydown',e=>{
  if($('#pictureViewer')?.open){
    if(e.key==='Escape'){e.preventDefault();$('#pictureViewer').close()}
    return;
  }
  if(e.key==='Escape'&&$('#overlay').hidden&&ServiceDesk.current()){ServiceDesk.back();return}
  if(e.key==='Escape')close();
  if(!ready||resetting||Direct.isOpen()||!e.metaKey)return;
  const key=e.key.toLowerCase();
  if(['k','n','r'].includes(key)){e.preventDefault();if(key==='k')search();if(key==='n')editor();if(key==='r')connect()}
});
function refreshTimedView(){
  if(!ready||resetting||!$('#overlay').hidden)return;
  if(initialDay!==today()){if(chosen===initialDay)chosen=today();initialDay=today()}
  if(['home','task','calendar'].includes(active)&&document.activeElement?.tagName!=='INPUT')render();
}
setInterval(refreshTimedView,60000);
let resizeTimer;
window.addEventListener('resize',()=>{
  clearTimeout(resizeTimer);
  resizeTimer=setTimeout(()=>{if(ready&&active==='calendar'&&$('#overlay').hidden)render()},120);
});
post('load');
