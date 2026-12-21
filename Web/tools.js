'use strict';
// School links and actions are addressed by stable identifiers. The only HTML
// rendered here comes from the app, and all upstream text is escaped.
const CampusTools=(()=>{
  let catalog=[],course='',query='',category='全部',serviceQuery='',limit=60;
  let live=null,branch='',floor='',tomorrow=false,loading=false,error='',areas=null;
  let looking='',spaceData=null,spaceProblem=false,overviewPending=false,overviewFailed=false;
  const halls=[['35','北馆','李文正馆'],['64','西馆','逸夫馆'],['89','文科图书馆',''],['6','法律图书馆',''],['19','美术图书馆',''],['29','金融图书馆','']];
  const examples=[[212,878],[174,630],[98,536],[163,643],[56,186],[9,97]];
  const labels={discussion:'讨论',question:'答疑',survey:'问卷'};
  const kinds={file:'课程文件',discussion:'课堂讨论',question:'课程答疑',survey:'进行中问卷',saved:'已收藏'};
  const starred=key=>db.stars.includes(key);
  const star=(key,label='收藏')=>btn('pinService',icon('star',16),'ib pinService '+(starred(key)?'pinned':''),key,starred(key)?'取消收藏':label);
  const termStamp=k=>db.sync[k]?.time?'上次同步　'+time(db.sync[k].time):sample?'示例内容':'尚未连接';
  const searchBox=(id,hint,value)=>`<div class="find">${icon('search',16)}<input id="${id}" type="search" autocomplete="off" aria-label="${hint}" placeholder="${hint}" value="${esc(value)}"></div>`;
  function badgeText(bytes){
    if(!(bytes>0))return '大小未知';
    if(bytes<1024)return bytes+' B';
    if(bytes<1024*1024)return Math.ceil(bytes/1024)+' KB';
    if(bytes<1024**3)return (bytes/1024**2).toFixed(1)+' MB';
    return (bytes/1024**3).toFixed(1)+' GB';
  }
  const resourceById=id=>db.files.find(f=>f.id===id)||db.activities.find(a=>a.id===id);
  function fileIcon(item){
    const ext=(item.ext||item.title.match(/\.([a-zA-Z0-9]{2,5})$/)?.[1]||'').toUpperCase().replace(/^\./,'');
    const kind=item.kind;
    const color=kind?({survey:'teal',discussion:'violet',question:'blue'})[kind]||'violet':
      ext==='PDF'?'peach':ext.startsWith('DOC')?'blue':ext.startsWith('PPT')?'amber':ext.startsWith('XL')?'teal':'violet';
    const valid=/^[A-Z0-9]{1,5}$/.test(ext);
    return `<span class="docIcon ${color}">${kind?icon(kind==='survey'?'task':'chat',20):valid?esc(ext):icon('file',21)}</span>`;
  }
  function activityStatus(f){
    if(f.kind==='survey')return chip(f.submitted?'已填写':f.due?'截止 '+relative(f.due):'进行中',f.submitted?'green':'purple');
    return chip(f.replies+' 条回复','gray');
  }
  function resourceList(){
    const key=filter||'file',q=query.trim().toLowerCase();
    const records=key==='file'?db.files:key==='saved'?[...db.files,...db.activities].filter(r=>starred(r.id)):db.activities.filter(a=>a.kind===key);
    const list=records.filter(x=>(!course||course===x.courseId)&&(!q||
        [x.title,x.course,x.text,x.author,x.folder,x.ext].join(' ').toLowerCase().includes(q)))
      .sort((a,b)=>key==='survey'?(a.due||Infinity)-(b.due||Infinity):(b.time||0)-(a.time||0));
    let result=list.slice(0,limit).map(f=>{
      const line=[f.course,f.kind?f.author:f.folder,!f.kind?badgeText(f.size):''].filter(Boolean).join('　·　');
      const details=`${fileIcon(f)}<div class="text"><strong>${esc(f.title)}</strong><small>${esc(line)}</small></div>
        ${f.kind?activityStatus(f):f.important?chip('重点','orange'):''}<small class="fileTime">${f.time?relative(f.time):'—'}</small>`;
      return `<div class="resourceRow">${btn('resource',details,'row',f.id,f.title)}
      ${star(f.id,'收藏到本机')}${f.kind?ib('resource','right','查看'+labels[f.kind],f.id):
        f.source==='demo'?ib('resource','eye','查看示例详情',f.id):ib('downloadFile','down','保存文件到 Mac',f.id)}</div>`;
    }).join('');
    const hint=key==='saved'?'点文件或讨论右侧的星号即可收藏':q||course?'请尝试换一个关键词或课程':'同步网络学堂后可在此查看';
    return `<div class="resourceHead"><strong>${kinds[key]}　<small>${list.length} 项</small></strong>
       <small>${key==='survey'?'按截止时间排序':'按最近更新排序'}</small></div>${result||empty('folder','暂无匹配内容',hint)}
       ${list.length>limit?btn('moreFiles','再显示 '+Math.min(60,list.length-limit)+' 项','more loadMore'):''}`;
  }
  function files(){
    if(!Object.hasOwn(kinds,filter))filter='file';
    if(course&&!db.courses.some(c=>c.id===course))course='';
    const names={file:'文件 '+db.files.length,discussion:'讨论',question:'答疑',survey:'问卷',saved:'收藏'};
    const source=db.sync.learn;
    const syncButton=btn(source&&!source.signedOut&&!source.needsLogin?'refreshOne':'sync',
        icon('sync',15)+(source?'更新学堂':'连接学堂'),'line','learn');
    return `<div class="tools"><div class="tabs">${Object.entries(names).map(([k,name])=>btn('fileTab',name,k===filter?'on':'',k)).join('')}</div>
      ${syncButton}</div>
      <section class="card resourceCard"><div class="filterLine">
        ${searchBox('fileSearch','搜索文件、课程或发布人',query)}
        <select aria-label="按课程筛选" id="courseFilter"><option value="">全部课程</option>${db.courses.map(c=>`<option value="${esc(c.id)}" ${c.id===course?'selected':''}>${esc(c.title)}</option>`).join('')}</select>
        <small>${termStamp('learn')}</small></div>
        ${source?.error||source?.warning?`<p class="warning">${esc(source.error||source.warning)}</p>`:''}
        <div id="resourceList">${resourceList()}</div></section>
      <p class="fine">${sample?'示例资料仅供预览，连接网络学堂后可下载自己的课程文件。':'只同步资料目录。文件在你选择保存位置后下载，预览与下载可能更新学堂阅读状态。'}</p>`;
  }
  function resource(id){
    const f=resourceById(id);
    if(!f)return notify('条目已经更新，请重新查找');
    const details=f.kind?[f.author,f.published?'发布于 '+time(f.published):'',f.kind==='survey'?'截止 '+time(f.due):f.replies+' 条回复']:
      [f.folder,f.ext,badgeText(f.size),time(f.time)];
    let buttons=f.source==='demo'?btn('sync','连接网络学堂','primary','learn'):f.kind?
      btn('detail',icon('arrow',16)+(f.kind==='survey'?'打开学堂问卷':'查看与回复'),'primary',f.href):
      btn('previewFile',icon('eye',16)+'预览','line',id)+btn('downloadFile',icon('down',16)+'下载文件','primary',id);
    if(f.source==='learn'&&f.kind==='survey'&&!f.submitted&&f.due>Date.now())buttons=btn('surveyTask','添加待办','line',f.id)+buttons;
    modal(`${chip(f.kind?f.label||labels[f.kind]:'课程文件')}
      <h2 class="subject">${esc(f.title)}</h2><p>${esc(f.course)}</p><div class="infobar">${icon('info',16)}${esc(details.filter(Boolean).join('　·　'))}</div>
      ${f.text?prose(f):''}
      ${f.source==='demo'?'<p>这是示例条目，连接学校后可打开自己的资料。</p>':''}
      <div class="actions">${btn('starResource',icon('star',16)+(starred(id)?'取消收藏':'收藏'),'line',id)}${buttons}</div>`,true);
  }
  function openService(key){
    if(key==='room'){close();Direct.rooms();return}
    if(key==='seat'||key==='record'){navigate('library',key==='record'?'mine':'seats');return}
    if(key==='learn'){navigate('courses');return}
    if(key==='year'){navigate('calendar');layout='almanac';render();return}
    const target=catalog.find(s=>s.key===key);
    if(target&&(target.view==='query'||['registration','info'].includes(key))){
      ServiceDesk.open(target);
      return;
    }
    close();
    post('service',key,{role:db.role});
  }
  function fetchSeats(which='',section='',next=false,force=false){
    if(!which){
      if(overviewPending)return;
      overviewPending=true;overviewFailed=false;
      if(active==='library')render();
      post('capacity','',{force});return;
    }
    if(loading&&branch===which&&floor===section&&tomorrow===next)return;
    SeatMap.clear();
    if(branch!==which)areas=null;
    looking='';spaceData=null;spaceProblem=false;
    branch=which;floor=section;tomorrow=next;loading=true;error='';
    if(active==='library')render();
    post('capacity',branch,{floor,tomorrow,force});
  }
  function availability(payload,failed=false){
    const p=payload&&JSON.parse(payload);
    if(failed||(p?.source==='capacity'&&!p.branch&&Array.isArray(p.counts))){
      overviewPending=false;overviewFailed=failed;
      if(!failed)live=p;
      if(active==='library'&&!branch)render();
      return;
    }
    if(!branch||(p&&p.branch!==branch))return;
    loading=false;error='';
    if(p)areas=p;
    else error='分区信息暂不可用，请稍后刷新。';
    if(active==='library')render();
  }
  function leaveBranch(){
    SeatMap.clear();if(branch)post('cancelLibrary');
    branch='';floor='';loading=false;areas=null;error='';looking='';spaceData=null;spaceProblem=false;
  }
  function readSpots(section){
    if(!areas?.sections?.some(a=>a.id===section))return;
    looking=section;spaceData=null;spaceProblem=false;
    const ticket=SeatMap.start(section,areas.date);
    render();
    post('spaces',section,{date:areas.date,branch,tomorrow,ticket});
  }
  function showSpots(payload){
    if(!looking)return;
    const p=payload&&JSON.parse(payload);
    if(p&&!SeatMap.matches(p))return;
    spaceProblem=!p||p.source!=='spaces'||!Array.isArray(p.spots)||p.section!==looking||p.date!==areas?.date;
    spaceData=spaceProblem?null:p;
    if(active==='library')render();
  }
  function numberList(section){
    if(looking!==section.id)return '';
    const plan=SeatMap.view(section,spaceData,!spaceData&&!spaceProblem);
    if(spaceProblem)return plan+'<p class="warning">座号暂不可用，请重新选择楼层或刷新余座。</p>';
    if(!spaceData)return plan+'<div class="spotNote">正在读取该分区的开放时段与座号…</div>';
    if(spaceData.closed)return plan+'<div class="spotNote">该分区当前没有开放时段，请核对图书馆安排。</div>';
    const when=spaceData.from+' — '+spaceData.end;
    return `${plan}<div class="spotNote">${when}　·　${spaceData.spots.length} 个可选座号。点座号核对预约。</div>
      <div class="spotGrid">${spaceData.spots.map(s=>btn('spot',esc(s),'line',s)).join('')}</div>`;
  }
  function seatOverview(){
    const hasCurrent=live&&date(live.time)===today(),demo=sample&&!hasCurrent&&!overviewFailed&&!overviewPending;
    const label=overviewPending?'正在读取…':hasCurrent?'图书馆公布 · '+clock(live.time)+' 更新':demo?'示例余量':'余量待更新';
    const cards=halls.map(([id,name,alias],i)=>{
      const entry=hasCurrent?live.counts.find(n=>n.id===id):null;
      const [free,total]=entry?[entry.free,entry.total]:demo?examples[i]:[null,null];
      const percent=total?Math.max(0,Math.min(100,100*free/total)):0;
      const color=percent>25?'teal':percent>10?'violet':'amber';
      const number=free==null?'—':String(free);
      return `<section class="card libraryCard ${color}">
        <div class="hallTitle"><h2>${name}</h2><small>${alias}</small></div>
        <div class="quantity"><b>${number}</b><small>${free==null?'暂未获取':'剩余　/　'+total+' 席'}</small></div>
        <div class="meter"><span style="width:${percent}%"></span></div>
        <div class="hallActions">${btn('seatSite','馆方原页'+icon('arrow',13),'more','branch-'+id)}
        ${btn('floors','选座预约'+icon('right',13),'reserve',id)}</div></section>`;
    }).join('');
    return `<div class="section seatHeader"><h2>今日余座 ${chip(label,demo?'orange':'gray')}</h2>
      ${btn('seatRefresh',icon('sync',14)+(demo?'读取公开余座':'刷新余座'),'more')}</div>
      ${overviewFailed?`<p class="warning infoError">余座暂未更新，请稍后刷新。仍可选择场馆查询分区。</p>`:''}
      <div class="hallGrid">${cards}</div>
      <p class="fine">${demo?'上方数字为示例。读取公开余座可查看图书馆当前公布的数量。':'余座为上次读取的全馆数量，会随选座变化。实际可约时段与座位以图书馆页面为准。'}</p>`;
  }
  function sectionView(){
    const selected=halls.find(x=>x[0]===branch);
    const choices=areas?.floors||[];
    const days=`<div class="tabs">${btn('seatDate','今天',!tomorrow?'on':'','today')}${btn('seatDate','明天',tomorrow?'on':'','tomorrow')}</div>`;
    let sections='';
    const current=areas?.floor===floor&&areas.date===add(today(),tomorrow?1:0);
    if(loading)sections=empty('sync',floor?'正在查询该层分区余座':'正在读取楼层',floor?'等待时可以切换其他楼层或日期':'楼层信息将按馆方目录更新');
    else if(error)sections=empty('info','未能更新',error);
    else if(!choices.length)sections=empty('info','学校暂未返回可选楼层','请进入学校选座页查看最新安排');
    else if(!floor)sections=empty('chair','选择楼层后查看分区余座','选择日期和楼层不会预订座位');
    else if(!current||!areas.sections.length)sections=empty('chair','暂无分区余座信息','请进入学校选座页查看当前场次');
    else sections=areas.sections.map(a=>`<div class="sectionCount"><strong>${esc(a.name)}</strong>
      <small>${a.total} 席</small>${chip('剩余 '+a.free,a.free?'green':'gray')}${btn('area',looking===a.id?'收起分区':'查看座位图','more',a.id)}</div>${numberList(a)}`).join('');
    return `<div class="tools">${btn('seatBack',icon('left',16)+'全部场馆','more')}${days}</div>
      <section class="card"><div class="section seatHeader"><h2>${selected[1]}<small>${fmt(add(today(),tomorrow?1:0))}</small></h2>
        ${btn('refreshFloor',icon('sync',14)+(floor?'刷新余座':'刷新楼层'),'line')}</div>
        <div class="floorLine">${choices.map(f=>btn('floor',esc(f.name),f.id===floor?'primary':'line',f.id)).join('')}</div>
        ${sections}
        <p>选择座号后可在 THUlink 内确认预约。只允许现场选座的区域以馆方安排为准。</p></section>`;
  }
  // Keep the library's status wording. A scheduled start alone doesn't prove check-in.
  function bookingBadge(record,room=false){
    const status=String(record.status||'').trim()||(room?'已预约':'状态未知');
    const label=room&&status==='已预约'&&record.end>0&&record.end<=Date.now()?'已结束':status;
    const key=label.replace(/\s+/g,'');
    let tone='neutral';
    if(/违约|爽约|违规|失约|超时未签|未按时签到|逾期未签|预约失败/.test(key))tone='alert';
    else if(/取消|撤销|已作废|已失效/.test(key))tone='cancelled';
    else if(/^(待签到|未签到|暂离|暂离中|临时离开|待确认|待审核|待审批|审核中|审批中)$/.test(key))tone='pending';
    else if(/^(使用中|正在使用|已签到|在座|在用|进行中)$/.test(key))tone='active';
    else if(/^(已预约|预约成功|预约中|已预订|已预定|待使用|未开始|已确认)$/.test(key))tone='reserved';
    return chip(label,'bookingStatus booking-'+tone);
  }
  function recordView(){
    function records(key){
      const s=db.sync[key],room=key==='rooms';
      const missing=!s?.time||s.signedOut||s.needsLogin;
      const rows=db.bookings.filter(r=>r.source===key||!room&&(!r.source||r.source==='demo')).sort((a,b)=>room?a.start-b.start:b.start-a.start);
      const hint=s?.needsLogin?'等待学校认证，之前的记录已保留。':s?.error;
      return `<section class="card bookingGroup"><div class="section seatHeader"><h2>${room?'研读间 · 未来七天':'阅览座位'} <small>${s?.time?termStamp(key):'尚未同步'}</small></h2>
        ${btn('connectFeed',icon('sync',15)+(ongoing===key?'正在更新':missing?'连接并读取':'更新记录'),'line',key)}</div>
        ${hint?`<p class="warning">${esc(hint)}</p>`:''}
        ${rows.map(r=>`<div class="record"><div class="text"><strong>${esc(r.location)}</strong><small>${fmt(r.start,true)}　${clock(r.start)}${r.end?' – '+clock(r.end):''}</small></div>
          ${bookingBadge(r,room)}${r.source==='seats'&&/^(?:已预约|预约成功|待签到|未签到|预约中|已预订|待使用)$/.test(r.status)?btn('cancelSeat','取消预约','more redtext',r.id):''}${btn('bookingEvent','添加到日程','more',r.id)}</div>`).join('')||
          empty(room?'building':'chair',missing?'等待连接':room?'未来七天没有研读间预约':'当前记录页没有座位预约',missing?'可从「同步数据」统一连接学校':'')}
        <div class="actions apart"><small>${room?'管理或取消前会重新核对预约。':'显示最近一次同步的座位记录页。'}</small>${room?btn('roomRecords','管理研读间预约','line'):btn('seatSite','官网记录'+icon('arrow',14),'line','record')}</div></section>`;
    }
    return records('rooms')+records('seats');
  }
  function library(){
    const bar=tabs({seats:'阅览座位',mine:'预约记录',more:'借阅与入馆'});
    const content=filter==='mine'?recordView():filter==='more'?serviceGrid(catalog.filter(s=>s.category==='图书馆')):
      branch?sectionView():seatOverview();
    return `<div class="tools">${bar}${btn('service',icon('building',17)+'研读间预约','primary','room')}</div>
      ${content}${filter==='seats'&&!branch?`<div class="libLinks">${[
        ['entry','calendar','入馆预约'],['loans','book','借阅与续借'],['library','search','馆藏检索'],['record','clock','预约记录']
      ].map(([k,i,s])=>btn('service',icon(i,18)+s+icon('right',13),'quickLink',k)).join('')}</div>`:''}`;
  }
  function serviceGrid(items){
    const tones={'综合':'violet','教学':'blue','生活':'amber','图书馆':'teal','网络':'rose'};
    return `<div class="serviceGrid">${items.map(item=>`<div class="card serviceCard ${tones[item.category]||'violet'}">
      ${btn('service',`<span class="symbol">${icon(item.icon,21)}</span><strong>${esc(item.title)}</strong>
        <small>${esc(item.description)}</small><span class="via">${esc(item.via)} ${icon('right',12)}</span>`,'serviceBody',item.key)}
      ${star('service:'+item.key,'收藏服务')}</div>`).join('')}</div>`;
  }
  function serviceResults(){
    const q=serviceQuery.trim().toLowerCase();
    const list=catalog.filter(s=>(category==='全部'||category===s.category||category==='收藏'&&starred('service:'+s.key))&&
      [s.title,s.category,s.description,s.via].join(' ').toLowerCase().includes(q));
    const pinned=s=>starred('service:'+s.key);
    list.sort((a,b)=>Number(pinned(b))-Number(pinned(a)));
    return list.length?serviceGrid(list):empty('search',category==='收藏'?'暂时没有收藏的服务':'没有找到服务','可以到信息门户查看完整应用列表');
  }
  function deadlines(){
    const list=db.deadlines.filter(d=>d.end>Date.now());
    const stale=db.sync.info?.datesUnavailable;
    return `<section class="card dates"><div class="section"><h2>${icon('calendar',18)}近期办事时间
      <small>${sample?'示例':stale?'未更新，请核对门户':termStamp('info')}</small></h2>
      ${btn('service','查看校园事务'+icon('right',14),'more','info')}</div>
      ${list.slice(0,3).map(d=>`<div class="dateRow"><strong>${esc(d.title)}</strong><small>${d.start?time(d.start)+' — ':''}${time(d.end)}</small>
         ${d.start&&d.start>Date.now()?chip('未开始','gray'):chip('进行中','green')}${btn('dateTask',icon('plus',14)+'待办','more',d.id)}</div>`).join('')||
         `<p>${db.sync.info?'暂无仍在有效期内的办事时间。':'连接信息门户，查看选课等事项的时间安排。'} ${btn('sync','读取信息门户','more','info')}</p>`}
      ${list.length>3?btn('allDates','全部 '+list.length+' 项'+icon('right',15),'more'):''}</section>`;
  }
  function services(){
    if(ServiceDesk.current())return ServiceDesk.view();
    return `<div class="tools serviceTools"><div class="tabs">${['全部','收藏','教学','图书馆','生活','网络','综合'].map(c=>btn('serviceTab',c,category===c?'on':'',c)).join('')}</div>
      ${searchBox('serviceSearch','搜索校园服务',serviceQuery)}</div>
      <div id="dateContainer" ${category!=='全部'||serviceQuery?'hidden':''}>${deadlines()}</div>
      <div id="serviceList">${serviceResults()}</div>
      <p class="fine">服务在 THUlink 内打开。部分校方系统需要校园网或 WebVPN。</p>`;
  }
  function toggleStar(id){
    if(starred(id))db.stars=db.stars.filter(x=>x!==id);else db.stars.push(id);
    persist();
    if(sample)notify('示例收藏仅在本次预览中生效');
  }
  function handle(action,v){
    switch(action){
      case 'fileTab':filter=v;limit=60;render();break;
      case 'resource':resource(v);break;
      case 'moreFiles':limit+=60;$('#resourceList').innerHTML=resourceList();break;
      case 'starResource':toggleStar(v);render();resource(v);break;
      case 'pinService':toggleStar(v);render();break;
      case 'courseFiles':query='';course=v;limit=60;navigate('files','file');break;
      case 'serviceTab':
        category=v;render();
        if(v==='教学')ServiceDesk.prepareRooms();
        break;
      case 'service':openService(v);break;

      case 'previewFile':case 'downloadFile':{
        const f=db.files.find(x=>x.id===v);
        if(!f||f.source!=='learn'||!f.fileId)return;
        post(action,f.fileId,{courseId:f.courseId,course:f.course,title:f.title});break;
      }
      case 'homework':case 'homeworkDetail':{
        const hw=db.tasks.find(t=>t.id===v);
        if(hw?.source!=='learn'||!hw.id.startsWith('hw:'))return;
        const quick=hw.state==='todo'&&!hw.offline&&!hw.group&&!hw.submitted&&hw.due>Date.now();
        if(action==='homework'&&quick){Direct.work(hw);break}
        if(action==='homework')close();
        post(action,hw.id.slice(3),{courseId:hw.courseId,title:hw.title,course:hw.course,quick});break;
      }
      case 'seatSite':post('service',v);break;
      case 'refreshFloor':fetchSeats(branch,floor,tomorrow,true);break;
      case 'roomRecords':Direct.rooms(true);break;
      case 'readRecords':Direct.records();break;
      case 'cancelSeat':Direct.seatCancel(v);break;
      case 'seatRefresh':fetchSeats();break;
      case 'floors':fetchSeats(v);break;
      case 'mapToggle':case 'mapZoom':SeatMap.control(action,v);break;
      case 'mapRetry':if(looking)readSpots(looking);break;
      case 'area':if(looking===v){post('cancelSection');SeatMap.clear();looking='';spaceData=null;render()}else readSpots(v);break;
      case 'spot':{
        const part=areas?.sections?.find(a=>a.id===looking);
        if(!part||!spaceData?.spots?.includes(v))return;
        const matches=spaceData.choices?.filter(c=>c.name===v);
        if(matches?.length!==1||!spaceData.segment)return notify('当前座号无法核对，请刷新余座');
        Direct.seat({date:spaceData.date,branch,section:looking,sectionName:part.name,floorName:part.floor,
          name:v,seatId:matches[0].id,from:spaceData.from,end:spaceData.end,segment:spaceData.segment},
          halls.find(row=>row[0]===branch)?.[1]);break;
      }
      case 'floor':fetchSeats(branch,v,tomorrow);break;
      case 'seatDate':fetchSeats(branch,floor,v==='tomorrow');break;
      case 'seatBack':leaveBranch();if(!sample&&(!live||Date.now()-live.time>60000))fetchSeats();render();break;
      case 'allDates':
        modal(`<h2>近期办事时间</h2>${db.deadlines.filter(d=>d.end>Date.now()).map(d=>btn('dateTask',`<div class="text"><strong>${esc(d.title)}</strong><small>${time(d.end)} 截止</small></div>${icon('plus',16)}`,'row',d.id)).join('')}`,true);break;
      case 'surveyTask':{
        const a=db.activities.find(a=>a.id===v&&a.kind==='survey');if(!a||!a.due||sample)return;
        editor({title:a.title,course:a.course,due:a.due,text:'网络学堂 · '+(a.label||'问卷')+'。请在课程资料中打开原问卷并提交。'});break;
      }
      case 'dateTask':{
        const d=db.deadlines.find(d=>d.id===v);if(!d)return;
        if(sample)return notify('连接信息门户后可添加实际事项');
        editor({title:d.title,course:'信息门户',due:d.end,text:d.start?'开始时间　'+time(d.start):''});break;
      }
      case 'bookingEvent':{
        const b=db.bookings.find(b=>b.id===v);if(!b)return;
        editor({title:b.source==='rooms'?'研读间预约':'图书馆自习',start:b.start,end:b.end||Math.min(b.start+3600000,at(date(b.start),'23:59')),location:b.location,
          text:b.source==='rooms'?'请按时签到。':'预约记录显示「'+b.status+'」。请按实际离馆时间调整结束时间。'});break;
      }
    }
  }
  function entered(page){
    if(page==='files'&&!filter){query='';course='';limit=60}
    if(page==='services'){category='全部';serviceQuery=''}
    if(branch)leaveBranch();
    if(page==='library'){
      if(!sample&&!overviewPending&&(!live||Date.now()-live.time>60000||date(live.time)!==today()))fetchSeats();
    }
  }
  function wipe(){
    ServiceDesk.clear();
    SeatMap.clear();
    overviewPending=false;overviewFailed=false;
    query='';course='';serviceQuery='';category='全部';branch='';floor='';areas=null;live=null;error='';loading=false;looking='';spaceData=null;spaceProblem=false;
  }
  document.addEventListener('input',ev=>{
    const el=ev.target;
    if(el.id==='fileSearch'){query=el.value;limit=60;$('#resourceList').innerHTML=resourceList()}
    if(el.id==='serviceSearch'){
      serviceQuery=el.value;$('#serviceList').innerHTML=serviceResults();$('#dateContainer').hidden=!!serviceQuery||category!=='全部';
    }
  });
  document.addEventListener('change',ev=>{
    if(ev.target.id==='courseFilter'){course=ev.target.value;limit=60;$('#resourceList').innerHTML=resourceList()}
  });
  return {services,library,bookingBadge,files,fileIcon,handle,entered,availability,showSpots,wipe,
    setCatalog:items=>{catalog=items},
    searchSources:()=>[['resource','课程资料',db.files],['resource','课程互动',db.activities],
      ['service','校园服务',catalog.map(s=>({title:s.title,id:s.key,course:s.category,text:s.description}))]]};
})();
