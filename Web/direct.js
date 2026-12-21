'use strict';
// All review screens are local. Each confirmation yields exactly one command.
// Drafts, chosen files, room availability and replies never enter campus.json.
const Direct=(()=>{
  let flow=null,pending=null;
  const writing=()=>!!pending?.write;
  const isOpen=()=>!!flow;
  const messages={
    login:'需要先登录学校系统。认证后返回这里，再次核对并确认。',changed:'状态或时段已经变化。请刷新后重新选择。',
    official:'学堂当前的交付规则不支持应用内提交，请核对作业要求。',wrongPage:'未进入对应作业，请重新登录并核对作业。',
    verify:'学校要求额外验证，请在校方系统按提示完成。',onsite:'未能确认此区允许线上预约。请查看馆方要求或到馆办理。',
    blocked:'未能核对请求，本次操作已停止。',file:'文件已变化或无法读取，请重新选择。',empty:'请填写正文或选择附件。',
    rejected:'学校未接受本次操作，请核对权限、时间和提交要求。',busy:'已有操作进行中，请稍后再试。',
    unavailable:'未能连接学校或读取当前状态，请检查校园网和登录状态。',unknown:'未收到明确回执。请先查记录，THUlink 不会自动重试。'
  };
  function dispose(){
    if(writing())return false;
    if(pending)post('stopQuery');
    if(flow?.source==='room')post('endRoomRead');
    if(flow?.draft)post('clearWorkFile',flow.draft);
    pending=null;flow=null;return true;
  }
  function dismiss(){
    if(!flow)return true;
    if(writing()){notify('正在等待学校回执，请稍候');return false}
    if(flow.type==='submit'&&!flow.receipt&&(flow.answer||flow.file)&&!flow.discard){
      flow.discard=true;draw();return false;
    }
    return dispose();
  }
  function begin(data){
    if(!dispose())return;
    Attachments.stop();
    flow=data;
  }
  function send(op,fields,write=false){
    if(!flow||pending)return;
    if(write&&sample){flow.error='示例模式不会办理预约或提交作业，请先连接学校。';draw();return}
    const request=crypto.randomUUID();
    pending={op,request,write};
    flow.error='';flow.login=false;
    draw();
    post('direct',op,{request,fields:{...fields,reviewed:write}});
  }
  const action=(a,s,primary=false,v='')=>btn('direct-'+a,s,primary?'primary':'line',v);
  function row(label,text){
    return `<div class="directRow"><small>${esc(label)}</small><strong>${esc(text)}</strong></div>`;
  }
  const actions=html=>`<div class="actions">${html}</div>`;
  function warning(){
    if(!flow.error)return '';
    return `<div class="directWarn" role="alert">${icon('info',17)}<div>${esc(flow.error)}
      ${flow.login?btn('direct-login','登录'+({submit:'网络学堂',room:'研读间系统',seat:'座位系统'})[flow.source],'more'):''}</div></div>`;
  }
  function frame(label,title,inner){
    modal(`<section id="direct" data-request="${pending?.request||''}" data-draft="${flow.draft||''}">${chip(label)}<h2 class="subject">${esc(title)}</h2>${inner}</section>`,true);
    if(writing())$('.dialog .dismiss').hidden=true;
  }
  function work(hw){
    if(hw.source!=='learn'||!hw.id.startsWith('hw:')||hw.state!=='todo'||hw.group||hw.offline||hw.submitted||!(hw.due>Date.now()))
      return notify('请先核对作业要求与提交状态');
    begin({type:'submit',source:'submit',hw,draft:crypto.randomUUID(),answer:'',file:null,review:false});
    draw();$('#workAnswer')?.focus();
  }
  function fileSelected(data){
    if(flow?.draft!==data.draft||!flow||flow.review||pending)return;
    if(data.error){flow.error='请选择不超过 20 MB 的非空普通文件。'}
    else{flow.file=data;flow.error=''}
    draw();
  }
  function workForm(){
    const {hw,answer,file,review}=flow;
    const label=file?file.name+' · '+(file.size>=1048576?(file.size/1048576).toFixed(1)+' MB':Math.ceil(file.size/1024)+' KB'):'未选择附件';
    const summary=`<p>${esc(hw.course)}　·　${esc(time(hw.due))} 截止</p>`;
    if(review){
      frame('核对作业',hw.title,summary+`<div class="directFacts">${row('接收方','清华大学网络学堂')+row('附件',label)}</div>
      <h4>作业正文</h4><div class="prose reviewText">${answer.trim()?esc(answer):'仅提交附件'}</div>
      <p>确认后，THUlink 会重新核对未交状态，再正式提交这份作业。</p>`+warning()+
      actions(action('edit','返回编辑')+action('confirm','确认提交',true)));return;
    }
    frame('提交作业',hw.title,summary+`<label for="workAnswer" class="workTitle">作业正文 <small id="answerCount">${answer.length} / 40000</small></label>
      <textarea id="workAnswer" placeholder="填写正文，也可以只交附件" maxlength="40000" rows="7">${esc(answer)}</textarea>
      <div class="workFile">${action('file',icon('clip',15)+(file?'更换附件':'选择附件'))}<span>${esc(file?label:'一个文件，最多 20 MB')}</span>
      ${file?ib('direct-removeFile','x','移除附件'):''}</div>`+warning()+
      actions(action('back','返回作业')+action('review','核对提交内容'+icon('right',14),true)));
    $('#workAnswer').value=answer;
  }
  function seat(fields,hall){
    begin({type:'seat',source:'seat',fields,hall});
    draw();
  }
  function records(){
    if(sample){connect();return}
    begin({type:'seatRecords',source:'seat'});
    send('seatRecords',{});
  }
  function seatCancel(id){
    const r=db.bookings.find(b=>b.id===id&&b.source==='seats');
    if(!r||!id.startsWith('seat:'))return;
    begin({type:'seatCancel',source:'seat',fields:{order:id.slice(5),location:r.location,start:r.start,status:r.status},record:r});
    draw();
  }
  function seatReview(){
    const x=flow.fields,cancel=flow.type==='seatCancel';
    const facts=cancel?row('位置',x.location)+row('预约时间',time(flow.record.start))+row('当前状态',x.status):
      row('场馆',flow.hall+' · '+x.floorName)+row('分区',x.sectionName)+row('预约日期',fmt(x.date,true)+'  星期'+weekNames[dow(x.date)])+row('开放时段',x.from+' — '+x.end);
    frame('图书馆 · 阅览座位',cancel?'取消这次预约？':'预约 '+x.name+' 号座位',
      `<div class="directFacts">${facts}</div><p>${cancel?'取消后座位将释放，无法保证能重新预约。':'按馆方公布的场次预约。确认时将再次检查座位状态，预约后请按时到馆签到。'}</p>`+
      warning()+actions(action('back',cancel?'保留预约':'重新选座')+action('confirm',cancel?'确认取消预约':'确认预约',true)));
  }
  // Store only the list of room types and anonymous slot intervals in RAM.
  // Never cache a reservation record, a submission or an authentication result.
  let types=null;
  const snapshots=new Map();
  const cacheKey=()=>flow.kind+'|'+flow.date;
  function clearRooms(){types=null;snapshots.clear()}
  function rooms(records=false){
    const previous=flow?.type==='room'?flow:null;
    const kinds=types&&Date.now()-types.time<300000?types.items:[];
    const kind=kinds.find(k=>k.id===previous?.kind)?.id||kinds[0]?.id||'';
    const day=previous?.date>=today()?previous.date:today();
    begin({type:'room',source:'room',kinds,date:day,kind,choices:[],records:[],view:records?'records':'list'});
    if(records)send('roomRecords',{});
    else if(kind)roomDay();
    else send('roomList',{});
  }
  function roomDay(force=false){
    flow.view='list';flow.choices=[];flow.room=null;flow.error='';flow.login=false;flow.loaded=0;
    const key=cacheKey(),cached=snapshots.get(key);
    if(!force&&cached&&Date.now()-cached.time<30000){
      flow.choices=cached.items;flow.loaded=cached.time;draw();return;
    }
    snapshots.delete(key);
    send('roomDay',{date:flow.date,kind:flow.kind});
  }
  function chooseRoom(id,when=0){
    const r=flow.choices.find(c=>c.id===id);
    if(!r)return;
    const view=RoomTimes.dayView(flow.date,r);
    const start=(when&&view.segments.find(s=>s.type==='free'&&s.start===when)?.next)||(!when&&view.next);
    if(!start){draw();notify('这个时段已无法满足最短预约时长，请重新选择。');return}
    flow.error='';flow.view='time';flow.room=r;
    flow.from=clock(start);flow.end=clock(start+r.min*60000);
    draw();
  }
  const legend=(selection=false)=>`<div class="timelineLegend">
    <span><i class="slot free"></i>空闲</span><span><i class="slot busy"></i>已占用</span>
    <span><i class="slot off"></i>已过 / 未开放</span>${selection?'<span><i class="slot picked"></i>已选</span>':''}</div>`;
  function tickLabels(axis){
    return `<div class="timeTicks" aria-hidden="true">${axis.ticks.map(t=>`<span style="left:${axis.percent(t)}%">${clock(t)}</span>`).join('')}</div>`;
  }
  function track(r,view,axis,edit=false){
    const {start,end,now,segments}=view;
    const pos=(a,b)=>`left:${axis.percent(a)}%;width:${axis.percent(b)-axis.percent(a)}%`;
    const span=(a,b,type,title='')=>`<span class="slot ${type}" style="${pos(a,b)}" title="${esc(title)}"></span>`;
    let html='';
    for(const s of segments){
      const a=Math.max(now,s.start),b=s.end;
      if(s.type==='busy'&&s.start<now)html+=span(s.start,Math.min(now,b),'busy elapsed','已占用 '+clock(s.start)+'–'+clock(b));
      if(a>=b)continue;
      const range=clock(a)+'–'+clock(b);
      if(s.type==='busy')html+=span(a,b,'busy','已占用 '+range);
      else if(s.next && !edit){
        const hint=esc(r.name+' 空闲 '+range+'，从 '+clock(s.next)+' 开始选择');
        html+=`<button type="button" data-a="direct-slot" data-v="${esc(r.id)}:${s.start}" class="slot free" style="${pos(a,b)}" aria-label="${hint}" title="${hint}"></button>`;
      }else html+=span(a,b,'free','空闲 '+range+(s.next?'':'，不足最短时长'));
    }
    if(edit&&RoomTimes.valid(flow.date,r,flow.from,flow.end,now))
      html+=span(at(flow.date,flow.from),at(flow.date,flow.end),'picked','已选 '+flow.from+'–'+flow.end);
    const grid=axis.ticks.slice(1,-1).map(t=>`<i style="left:${axis.percent(t)}%"></i>`).join('');
    const current=now>start&&now<end?`<b style="left:${axis.percent(now)}%" title="当前 ${clock(now)}"></b>`:'';
    const summary=view.busy.map(t=>clock(t.start)+'–'+clock(t.end)).join('、');
    return `<div class="roomTrack" role="group" aria-label="${esc(r.name+' 开放 '+r.from+' 至 '+r.end+(summary?'，占用 '+summary:'，无占用'))}">${html}${grid}${current}</div>`;
  }
  function roomBoard(choices){
    const now=Date.now();
    const views=choices.map(r=>RoomTimes.dayView(flow.date,r,now));
    const axis=RoomTimes.axis(views);
    return `<div class="roomBoard">
      <div class="timelineMeta">${legend()}<small>${flow.loaded?clock(flow.loaded)+' 更新':''}</small></div>
      <div class="roomLine timeHead"><small>研读间</small>${tickLabels(axis)}<small>预约</small></div>
      <div class="roomRows">${choices.map((r,i)=>{
        const v=views[i];
        const note=v.next?'最早 '+clock(v.next):'无可约时段';
        return `<div class="roomRow roomLine"><div title="${esc(r.area+' · '+r.name+'　'+r.from+'–'+r.end)}"><strong>${esc(r.name)}</strong><small>${esc(r.area)}</small></div>
          ${track(r,v,axis)}
          ${v.next?btn('direct-room','选择时段','line',r.id,'选择时段 · '+r.name+' · '+note):'<small class="noSlot">无可约时段</small>'}</div>`
      }).join('')}</div>
      <small class="roomCaption">点击满足时长的空闲色块可选时段。${flow.date===today()?'竖线标记当前时间。':''}</small>
    </div>`;
  }
  function roomPreview(){
    const r=flow.room,view=RoomTimes.dayView(flow.date,r),axis=RoomTimes.axis([view]);
    const ranges=view.busy.map(t=>clock(t.start)+'–'+clock(t.end)).join('、');
    return `<div class="timelineMeta">${legend(true)}</div>${tickLabels(axis)}${track(r,view,axis,true)}
      <small class="roomCaption">${ranges?'已占用 '+ranges:'当前没有占用记录'}</small>`;
  }
  function roomForm(){
    const {view,kinds,date:day,kind,room:r,choices,records}=flow;
    let inner='';
    if(view==='time'||view==='review'){
      const editing=view==='time';
      inner=`<div class="directFacts">${row('位置',r.area+' · '+r.name)+row('日期',fmt(day,true))+row('开放时间',r.from+' — '+r.end)}${editing?'':row('预约时段',flow.from+' — '+flow.end)}</div>`;
      inner+=`<div id="roomPreview">${roomPreview()}</div>`;
      if(editing)inner+=`<div class="fields">
        <label>开始<input type="time" id="roomFrom" value="${esc(flow.from)}"></label>
        <label>结束<input type="time" id="roomEnd" value="${esc(flow.end)}"></label></div>
        <p>可约 ${r.min} 至 ${r.max} 分钟。</p>`;
      else inner+='<p>将以当前登录账号预约单人研读间。请按时签到，具体规则以馆方预约须知为准。</p>';
      inner+=warning()+actions(action(editing?'roomBack':'time',editing?'返回列表':'修改时间')+action(editing?'review':'confirm',editing?'核对预约':'确认预约',true));
    }else if(view==='cancel'){
      const record=flow.record;
      inner=`<div class="directFacts">${row('研读间',record.name)+row('预约时段',time(record.start)+' — '+clock(record.end))}</div><p>取消后将释放这个时段。</p>`+
        warning()+actions(action('records','保留预约')+action('confirm','确认取消预约',true));
    }else{
      const mine=view==='records';
      inner=`<div class="roomTabs tabs">${btn('direct-list','单人研读间',mine?'':'on')+btn('direct-records','我的预约',mine?'on':'')}</div>`;
      if(!mine&&kinds.length){
        inner+=`<div class="fields"><label>场馆与类型<select id="roomKind">${kinds.map(k=>`<option value="${esc(k.id)}" ${k.id===kind?'selected':''}>${esc(k.name)}</option>`).join('')}</select></label>
          <label>日期<select id="roomDate">${Array.from({length:7},(_,i)=>add(today(),i)).map(d=>`<option value="${d}" ${d===day?'selected':''}>${fmt(d)}　星期${weekNames[dow(d)]}</option>`).join('')}</select></label></div>`;
      }
      const rows=records.map(r=>`<div class="roomRow"><div><strong>${esc(r.name)}</strong><small>${esc(time(r.start)+' — '+clock(r.end))}</small></div>${CampusTools.bookingBadge(r,true)}${r.own&&r.start>Date.now()?action('cancelRoom','取消预约',false,r.id):''}</div>`);
      inner+=warning();
      if(pending)inner+='<div class="directWait" role="status">'+icon('sync',20)+'正在读取当天的占用情况…</div>';
      else if(!mine&&choices.length)inner+=roomBoard(choices);
      else if(!flow.error)inner+=`<div class="roomRows">${rows.join('')||`<p>${mine?'近期没有预约记录':'未找到可显示的单人研读间，可切换日期或场馆。'}</p>`}</div>`;
      if(!pending)inner+=actions(btn('direct-roomSite','团体研讨间等服务'+icon('arrow',14),'more')+action(mine?'records':kinds.length?'day':'list',icon('sync',14)+'刷新'));
    }
    frame('图书馆 · 研读间',({time:'选择时段',review:'核对预约',cancel:'取消研读间预约？'})[view]||'研读间预约',inner);
  }
  function review(){
    flow.error='';flow.login=false;
    if(flow.type==='submit'){
      if(!flow.answer.trim()&&!flow.file){flow.error=messages.empty;draw();return}
      flow.review=true;
    }else{
      const r=flow.room, a=at(flow.date,flow.from),b=at(flow.date,flow.end),minutes=(b-a)/60000;
      if(!flow.from||!flow.end||!(a>Date.now()&&minutes>=r.min&&minutes<=r.max)||flow.from<r.from||flow.end>r.end)
        flow.error='请在开放时间内选择符合时长要求的未来时段。';
      else if(r.busy.some(t=>a<t.end&&b>t.start))flow.error='这个时段已被占用，请重新选择。';
      else flow.view='review';
    }
    draw();
  }
  function confirm(){
    if(!flow||pending||flow.receipt||flow.discard)return;
    if(flow.type==='submit'&&flow.review){
      const h=flow.hw;
      send('submit',{value:h.id.slice(3),courseId:h.courseId,course:h.course,title:h.title,draft:flow.draft,answer:flow.answer,fileKey:flow.file?.key||''},true);
    }else if(flow.source==='seat')send(flow.type,flow.fields,true);
    else if(flow.view==='review'){
      const r=flow.room;
      send('roomBook',{date:flow.date,kind:flow.kind,room:r.id,name:r.name,area:r.area,from:flow.from,end:flow.end},true);
    }else if(flow.view==='cancel'){
      const r=flow.record;send('roomCancel',{uuid:r.id,start:r.start,end:r.end,name:r.name},true);
    }
  }
  function draw(){
    if(!flow)return;
    if(pending?.op==='roomDay'){roomForm();return}
    if(pending){
      frame('THUlink · 校园服务',pending.write?'正在核对并发送':flow.source==='seat'?'读取预约记录':'读取研读间信息',
        `<div class="directWait" role="status">${icon('sync',21)}${pending.write?'正在等待学校回执，请保持 THUlink 打开。':'正在连接图书馆…'}</div>`);return;
    }
    if(flow.discard){
      frame('提交作业','放弃这次编辑？','<p>正文和附件选择仅保留在当前窗口，退出后不会保存。</p>'+
        actions(action('keep','继续编辑',true)+action('discard','放弃编辑')));return;
    }
    if(flow.receipt){
      const unknown=flow.receipt==='unknown',hw=flow.type==='submit';
      const title=unknown?'结果待核实':({sent:'作业已提交',booked:'预约成功',cancelled:'预约已取消'})[flow.receipt];
      const item=flow.hw?.title||flow.record?.name||flow.room?.name||flow.fields?.name||flow.fields?.location;
      frame(unknown?'未收到确认':'学校已确认',title,
        `<div class="directWait ${unknown?'uncertain':'confirmed'}">${icon(unknown?'info':'check',20)}${esc(item)}</div><p>${unknown?messages.unknown:hw?'网络学堂已接收，正在更新作业状态。':'请在预约记录中核对最新状态。'}</p>`+
        (unknown&&hw&&flow.answer?'<h4>本次填写的正文（关闭前可复制留存）</h4><div class="prose reviewText">'+esc(flow.answer)+'</div>':'')+
        actions(action('done','关闭')+action('result',hw?'查看作业':'预约记录',true)));return;
    }
    if(flow.type==='seatRecords'){
      frame('图书馆 · 阅览座位','读取预约记录',warning()+actions(action('done','关闭')+action('refreshRecords','重试',true)));return
    }
    if(flow.type==='submit')workForm();
    else if(flow.source==='seat')seatReview();
    else roomForm();
  }
  function receive(data){
    if(!pending||pending.request!==data.request||!flow)return;
    const {op,write}=pending;
    if(flow.source==='room'&&(write||['login','verify'].includes(data.code)))clearRooms();
    pending=null;
    if(write&&['sent','booked','cancelled','unknown'].includes(data.code)){
      flow.receipt=data.code;
      if(op==='submit'&&data.code==='sent'){
        const hw=db.tasks.find(t=>t.source==='learn'&&t.id===flow.hw.id&&t.courseId===flow.hw.courseId);
        if(hw){hw.state='sent';persist();render()}
      }
      draw();
      const source=flow.source==='seat'?'seats':flow.source==='submit'?'learn':'rooms';
      if(source&&SyncPlan.connected(db).includes(source))beginSync(true,source);
      return;
    }
    if(data.code!=='ok'){
      // Recover only a read. An interrupted write stays at the review step.
      const source=flow.source==='room'?'rooms':flow.source==='seat'?'seats':'';
      if(!write&&data.code==='login'&&!flow.recovered&&source&&!ongoing&&
        SyncPlan.connected(db).includes(source)&&db.sync[source]?.unified){
        flow.recovered=true;
        flow.reconnect=source;
        flow.error='正在通过清华统一登录恢复连接…';draw();
        beginSync(true,[source]);
        if(ongoing)return;
        flow.reconnect='';
      }
      flow.error=messages[data.code]||messages.unavailable;
      flow.login=['login','wrongPage','unavailable','verify'].includes(data.code);
      if(op==='submit'&&data.code==='changed')flow.error='这份作业已不在未交列表或要求已变更，请先更新作业。';
      if(data.code==='file')flow.review=false;
      draw();return;
    }
    if(op==='seatRecords'&&Array.isArray(data.bookings)){
      Campus.merge(db,{source:'seats',bookings:data.bookings});persist();dispose();navigate('library','mine');notify('已更新座位预约记录');return;
    }
    if(op==='roomList'){
      flow.kinds=data.kinds||[];flow.kind=flow.kinds[0]?.id;
      if(flow.kind)types={time:Date.now(),items:flow.kinds};
      if(flow.kind){roomDay();return}
    }else if(op==='roomDay'){
      flow.choices=data.choices||[];flow.loaded=Date.now();
      for(const [key,s] of snapshots)if(flow.loaded-s.time>=30000)snapshots.delete(key);
      snapshots.set(cacheKey(),{time:flow.loaded,items:flow.choices});
    }
    else if(op==='roomRecords')flow.records=data.records||[];
    draw();
  }
  function handle(a,v){
    if(!a.startsWith('direct-'))return false;
    if(!flow||pending)return true;
    switch(a.slice(7)){
      case 'login':post('directLogin',flow.source==='submit'?'learn':flow.source);break;
      case 'review':review();break;
      case 'confirm':confirm();break;
      case 'file':post('workFile',flow.draft);break;
      case 'removeFile':post('clearWorkFile',flow.draft);flow.file=null;draw();break;
      case 'edit':flow.review=false;flow.error='';draw();break;
      case 'back':{const id=flow.hw?.id;if(!dismiss())break;close();if(id)detail('task',id);break}
      case 'keep':flow.discard=false;draw();break;
      case 'discard':{const id=flow.hw?.id;dispose();close();if(id)detail('task',id);break}
      case 'room':chooseRoom(v);break;
      case 'slot':{const [id,when]=v.split(':');chooseRoom(id,Number(when));break}
      case 'time':flow.view='time';flow.error='';draw();break;
      case 'roomBack':flow.view='list';flow.error='';draw();break;
      case 'day':roomDay(true);break;
      case 'list':rooms();break;
      case 'records':rooms(true);break;
      case 'refreshRecords':records();break;
      case 'roomSite':post('service','room');break;
      case 'cancelRoom':flow.record=flow.records.find(r=>r.id===v&&r.own);if(flow.record){flow.view='cancel';draw()}break;
      case 'result':{
        const source=flow.source,id=flow.hw?.id;
        dispose();close();
        if(source==='room')rooms(true);
        else if(source==='seat'){navigate('library','mine');if(!ongoing)records()}
        else if(id)detail('task',id);
        break;
      }
      case 'done':dispose();close();break;
    }
    return true;
  }
  function afterSchoolSync(){
    if(!flow?.reconnect||pending)return;
    const source=flow.reconnect;
    flow.reconnect='';
    if(db.sync[source]?.needsLogin||db.sync[source]?.error||!db.sync[source]?.time){
      flow.error='暂未恢复登录。请从「同步数据」确认学校验证状态。';flow.login=true;draw();return;
    }
    if(flow.type==='seatRecords'){dispose();close();navigate('library','mine');return}
    if(flow.view==='records')send('roomRecords',{});
    else if(flow.kind)roomDay(true);
    else send('roomList',{});
  }
  function authReturn(){
    if(!flow||pending)return;
    if(flow.type==='seatRecords'){records();return}
    if(flow.type==='room'&&flow.view==='list'&&flow.kind){roomDay();return}
    if(flow.type==='room'&&['list','records'].includes(flow.view)){rooms(flow.view==='records');return}
    flow.login=false;flow.error='请核对当前信息。返回 THUlink 不会自动发送。';draw();
  }
  document.addEventListener('input',e=>{
    if(!flow||pending)return;
    if(e.target.id==='workAnswer'){flow.answer=e.target.value;$('#answerCount').textContent=flow.answer.length+' / 40000'}
    if(e.target.id==='roomFrom')flow.from=e.target.value;
    if(e.target.id==='roomEnd')flow.end=e.target.value;
    if(['roomFrom','roomEnd'].includes(e.target.id)&&$('#roomPreview'))$('#roomPreview').innerHTML=roomPreview();
  });
  document.addEventListener('change',e=>{
    if(!flow||!['roomKind','roomDate'].includes(e.target.id))return;
    if(pending?.op==='roomDay'){post('stopQuery');pending=null}
    if(pending)return;
    if(e.target.id==='roomDate'){flow.date=e.target.value;roomDay()}
    if(e.target.id==='roomKind'){flow.kind=e.target.value;roomDay()}
  });
  setInterval(()=>{
    if(flow?.type!=='room'||pending||flow.receipt||flow.date!==today())return;
    if(flow.view==='list'&&flow.choices.length&&$('.roomBoard')){
      const top=$('.roomBoard .roomRows').scrollTop;
      $('.roomBoard').outerHTML=roomBoard(flow.choices);
      $('.roomBoard .roomRows').scrollTop=top;
    }else if($('#roomPreview'))$('#roomPreview').innerHTML=roomPreview();
  },60000);
  return {work,seat,seatCancel,records,rooms,clearRooms,receive,afterSchoolSync,authReturn,fileSelected,isOpen,dismiss,dispose,handle,writing};
})();
