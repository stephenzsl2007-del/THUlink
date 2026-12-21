const q=s=>document.querySelector(s);
function click(s){let el=q(s); if(!el)throw Error('not found '+s+' | '+document.body.innerText.slice(0,200));el.click()}
function check(cond,name){if(!cond)throw Error(name)}
const directResult=(code,extra={})=>window.receive('direct',JSON.stringify({request:q('#direct').dataset.request,code,...extra}));
const directClick=name=>click('[data-a="direct-'+name+'"]');
const nav=k=>click('button[data-a=nav][data-v='+k+']');
const deskClick=k=>click('#serviceList [data-a=service][data-v='+k+']');
const deskReply=(result,state=ServiceDesk.current())=>window.receive('hallResult',JSON.stringify({id:state.id,request:state.request,result}));
const deskChange=(s,v)=>{q(s).value=v;q(s).dispatchEvent(new Event('change',{bubbles:true}))};
const deskFits=()=>check(q('#body').scrollWidth<=q('#body').clientWidth+1,'Service view too wide');
switch(stage){
 case 'home':{
    check(q('.hero'),'Home missing: '+document.body.innerText.slice(0,300));
    check(document.title==='THUlink'&&q('.brand').textContent==='THUlink','App name');
    check(q('.hero h3').textContent.endsWith('，同学'),'Demo greeting');
    check(q('#indices')?.children.length===13&&q('#campusTime')?.dateTime.length===8,'Campus clock is ready');
    const logo=q('.brand img');
    check(logo?.complete&&logo.naturalWidth===512&&logo.naturalHeight===512&&logo.src.endsWith('/tsinghua-cards.svg'),'Sidebar SVG logo');
    break;
 }
 case 'week':nav('calendar');check(q('.block'),'Calendar empty');break;
 case 'tasks':nav('task');click('[data-a=toggle]');check(q('.listcard').querySelectorAll('.trow').length===3,'Toggle');click('[data-v=done]');click('[data-v=t0]');click('[data-v=open]');break;
 case 'notes':nav('notes');click('.notice');click('[data-a=star]');click('[data-a=close]');break;
 case 'courses':nav('courses');break;
 case 'settings':
    nav('settings');
    q('#toast').hidden=true;
    check(q('[data-a=setupLogin]')&&!q('input[type=password]'),'Native login setup, no HTML credential form');
    for(const state of ['enabled','paused','locked','removal','off']){
      window.receive('schoolLogin',JSON.stringify({state,recover:false}));
      check(!!q('[data-a=forgetLogin]')===(state!=='off'),'Only saved entries can be removed');
      check(!!q('[data-a=resumeLogin]')===['paused','locked'].includes(state),'Resume paused automatic login');
      check(!q('input[type=password]'),'Credentials must stay in the native sheet');
    }
    break;
 case 'settingsChange':
    check(q('#remember').checked&&q('#frequency').value==='30','Default sync controls');
    q('#frequency').value='60';q('#frequency').dispatchEvent(new Event('change',{bubbles:true}));break;
 case 'rememberOff':
    check(q('#frequency').value==='60','Save interval');
    q('#remember').click();click('[data-a=ok]');break;
 case 'rememberOn':
    check(!q('#remember').checked&&!q('[data-a=setupLogin]'),'Temporary browsing cannot enable renewals');
    q('#remember').click();click('[data-a=ok]');break;
 case 'syncSample':
    check(q('#remember').checked,'Persistence not restored');
    window.receive('result',JSON.stringify({source:'info',notes:[{title:'样例通知',id:'n',course:'学校',time:Date.now(),kind:'校园事务'}]}));
    click('[data-a=ok]');nav('settings');check(q('.runAll'),'No run button');
    click('.runAll');
    window.receive('syncing','info');
    window.receive('needLogin','info');
    window.receive('syncFinished');
    check(document.body.innerText.includes('需要重新登录'),'Expiration not visible');
    click('header .primary');
    for(const [state,issue,verification,button] of [
      ['locked','','','resumeLogin'],['paused','','','resumeLogin'],
      ['paused','verification','info','continueVerification'],['paused','rejected','','setupLogin']
    ]){
      window.receive('schoolLogin',JSON.stringify({state,issue,verification,pending:'info'}));
      check(q('.dialog [data-a='+button+']'),'Recovery action missing for '+issue+state);
      check(!q('.sources').innerText.includes('已暂停自动同步'),'Expired source permanently disabled');
      check(q('.dialog').scrollWidth<=q('.dialog').clientWidth+1,'Recovery dialog overflow');
    }
    click('.dismiss');break;
 case 'syncRecover':
    window.receive('schoolLogin',JSON.stringify({state:'enabled',recover:true}));
    check(q('.runAll').disabled,'Reconnecting an expired source after enrollment');
    window.receive('syncing','info');
    window.receive('synced',JSON.stringify({source:'info',notes:[{title:'自动刷新成功',id:'n2',course:'学校',time:Date.now(),kind:'校园事务'}]}));
    window.receive('syncFinished');
    nav('notes');check(document.body.innerText.includes('自动刷新成功'),'Automatic merge not applied');
    nav('settings');click('[data-a=logout]');click('[data-a=ok]');break;
 case 'afterLogout':
    check(!q('.runAll')&&document.body.innerText.includes('已退出登录'),'Did not disconnect');
    nav('notes');check(document.body.innerText.includes('自动刷新成功'),'Logout erased cache');nav('settings');break;
 case 'connect':
    click('header .primary');
    check(q('.dialog .joinSchool')&&document.querySelectorAll('.dialog .source').length===5,'Unified entry and five feeds');
    check(q('.dialog [data-a=schoolIdentity]')&&!q('.dialog input[type=password]'),'University identity stays in the dedicated view');
    break;
 case 'details':click('.dismiss');nav('home');click('[data-a=task]');break;
 case 'files':
    click('.dismiss');nav('files');check(q('.resourceRow'),'Course resources missing');
    click('[data-a=resource]');click('[data-a=starResource]');click('.dismiss');
    click('[data-a=fileTab][data-v=saved]');check(document.querySelectorAll('.resourceRow').length===1,'Star a file');
    click('[data-a=fileTab][data-v=question]');check(document.querySelectorAll('.resourceRow').length===2,'Question tab');
    click('[data-a=fileTab][data-v=survey]');check(document.querySelectorAll('.resourceRow').length===1,'Survey tab');
    click('[data-a=fileTab][data-v=file]');
    q('#fileSearch').value='二叉树';q('#fileSearch').dispatchEvent(new Event('input',{bubbles:true}));
    check(document.querySelectorAll('.resourceRow').length===1,'Filter course resources');
    nav('files');break;
 case 'library':nav('library');check(document.querySelectorAll('.libraryCard').length===6,'Library branches');break;
 case 'services':
    nav('services');check(document.querySelectorAll('.serviceCard').length>=25,'No official services');
    q('#serviceSearch').value='空闲教室';q('#serviceSearch').dispatchEvent(new Event('input',{bubbles:true}));
    check(document.querySelectorAll('.serviceCard').length===1,'Filter services');
    nav('services');click('[data-a=pinService]');click('[data-a=serviceTab][data-v=收藏]');
    check(document.querySelectorAll('.serviceCard').length===1,'Favorite');
    nav('services');break;
 case 'small':nav('home');break;
 case 'smallLibrary':nav('library');break;
 case 'smallFiles':nav('files');break;
 case 'smallServices':nav('services');break;
 case 'deskRegistration':{
    check(!q('.serviceBody .via')?.innerText.includes('↗'),'External link');
    deskClick('learn');check(active==='courses'&&q('[data-a=deskSite][data-v=learn]'),'Learn route');
    nav('services');deskClick('year');check(active==='calendar'&&layout==='almanac','Calendar route');
    nav('services');deskClick('info');check(q('.deskPanel')&&q('[data-a=deskNotices]'),'Local info missing');
    click('[data-a=deskBack]');click('[data-a=serviceTab][data-v=教学]');
    deskClick('registration');check(q('.deskJump')&&q('[data-a=deskSite][data-v=registration]'),'Registration route');deskFits();
    break;
 }
 case 'deskMarks':{
    click('[data-a=deskBack]');check(q('.serviceTools .on').textContent==='教学','Category lost');
    sample=false;
    deskClick('transcript');
    const old={...ServiceDesk.current()};
    click('.deskRole button:not(.on)');
    deskReply({rows:[{name:'错误身份'}]},old);
    check(!q('.desk').innerText.includes('错误身份')&&q('[aria-busy=true]'),'Wrong user report');
    const row={name:'示例课程 <img src=x>',code:'TEST-112',term:'2026 春季',credits:'3',point:'3.6',grade:'A-'};
    deskReply({rows:[row,{...row,name:'工程设计',term:'2026 秋季'}]});
    check(q('.deskTable')&&!q('.desk img')&&!JSON.stringify(db).includes('TEST-112'),'Grade leak or unsafe HTML');
    deskChange('#deskSemester','2026 春季');check(document.querySelectorAll('.deskMark').length===2,'Term switch');
    deskChange('#deskSemester','');deskFits();break;
 }
 case 'deskRooms':{
    click('[data-a=deskBack]');deskClick('classrooms');
    deskReply({buildings:[{name:'六教',week:6},{name:'三教',week:6}]});
    check(ServiceDesk.current().step==='building','Missing initial building lookup');
    const grid={week:6,weeks:[6,7],building:'六教',dates:['03.16','03.17','03.18','03.19','03.20','03.21','03.22'],
      rows:Array.from({length:8},(_,i)=>({name:'6A'+(101+i),states:Array.from({length:42},(_,t)=>['课','空','考','空','停','借','空','未知'][(t+i)%8])}))};
    deskReply(grid);click('[data-a=deskDay][data-v="1"]');deskChange('#deskSlot',0);
    check(document.querySelectorAll('.deskRoomGrid:not(.head)').length===3&&!q('.picked:not(.free)'),'Slot filter');
    deskChange('#deskSlot',-1);deskChange('#deskBuilding',1);deskReply({...grid,building:'三教'});
    deskChange('#deskWeek',7);deskReply({...grid,week:7,building:'三教'});
    check(q('#deskWeek').value==='7'&&q('#deskBuilding').value==='1','Week or building selection');
    check(q('.desk').innerText.includes('未知'),'Unknown status must be visible');
    click('[data-a=deskRead]');
    const whole={...grid,wholeWeek:true,rows:grid.rows.map((r,i)=>({...r,building:i%2?'六教':'三教'}))};
    deskReply(whole);deskChange('#deskBuilding',1);
    check(document.querySelectorAll('.deskRoomGrid:not(.head)').length===4&&!ServiceDesk.current().busy,'Local building filter');
    deskChange('#deskWeek',7);deskReply({...whole,week:7,rows:[...whole.rows].reverse()});
    check(q('#deskBuilding').selectedOptions[0].textContent==='三教','Keep building by name');
    deskFits();break;
 }
 case 'deskRoomCache':{
    click('[data-a=deskBack]');ServiceDesk.clear();deskClick('classrooms');
    const before=ServiceDesk.current().request;
    click('[data-a=deskBack]');deskClick('classrooms');
    check(ServiceDesk.current().request===before,'Second request on return');
    const rows=Array.from({length:423},(_,i)=>({name:'测试教室'+(i+1),building:i%2?'六教':'三教',
      states:Array.from({length:42},(_,t)=>['课','空','空','借','考','空'][(t+i)%6])}));
    deskReply({wholeWeek:true,week:15,weeks:[15,16],dates:['12.21','12.22','12.23','12.24','12.25','12.26','12.27'],rows});
    click('[data-a=deskBack]');
    const start=performance.now();
    deskClick('classrooms');
    check(!ServiceDesk.current().busy&&q('.deskRoomGrid:not(.head)').offsetHeight>0&&
      document.querySelectorAll('.deskRoomGrid:not(.head)').length===423,'Week cache unavailable');
    window.roomCacheTime=performance.now()-start;
    click('[data-a=deskRead]');
    check(q('.deskRoomUpdate')&&q('#deskWeek').disabled&&q('.deskRoomGrid'),'Blank refresh');
    deskChange('#deskBuilding',1);deskChange('#deskSlot',1);
    deskReply({issue:'timeout'});
    check(q('.deskRoomUpdate.warning')&&q('.free.picked')&&!q('#deskWeek').disabled,'Timeout lost the usable table');
    click('[data-a=deskRead]');
    deskReply({wholeWeek:true,week:15,weeks:[15,16],dates:['12.21','12.22','12.23','12.24','12.25','12.26','12.27'],rows});
    check(!q('.deskRoomUpdate')&&q('#deskBuilding').value==='1'&&q('#deskSlot').value==='1','Lost filters');
    deskFits();break;
 }
 case 'deskEvaluations':{
    click('[data-a=deskBack]');deskClick('evaluation');
    deskReply({rows:[{name:'计算机基础',complete:true,index:-1},{name:'工程设计',complete:false,index:2}]});
    check(q('progress').value===1&&q('.deskRow button').dataset.v==='2','Evaluation order or form selection');
    deskFits();break;
 }
 case 'deskGuides':{
    click('[data-a=deskBack]');deskClick('academic');
    deskReply({rows:[{name:'课程手续',type:'办事指南',index:0},{name:'考试安排',type:'教务公告',index:1}]});
    click('[data-a=deskGroup][data-v=教务公告]');
    check(q('.deskRow').dataset.v==='1','Guide filtering');deskFits();break;
 }
 case 'deskBlocked':{
    click('[data-a=deskBack]');click('[data-a=serviceTab][data-v=生活]');deskClick('invoice');
    deskReply({rows:[{name:'纸质材料',date:'2026-01-01',value:'0'}],page:1,count:21});
    click('[data-a=deskPage]');check(ServiceDesk.current().step==='page','Invoice page');
    deskReply({issue:'login'});check(q('[data-a=deskShow]')&&!q('.deskRow'),'Expired list');
    const beforeLogin=ServiceDesk.current().request;
    ServiceDesk.synced('info');
    check(beforeLogin!==ServiceDesk.current().request&&ServiceDesk.current().busy,'Missing retry after INFO sync');
    deskReply({issue:'entry'});click('[data-a=deskVPN]');
    check(ServiceDesk.current().vpn&&ServiceDesk.current().busy,'WebVPN fallback');
    deskReply({issue:'verify'});
    check(q('[data-a=deskShow]')&&!ServiceDesk.current().busy,'Do not repeat a verification');
    click('[data-a=deskBack]');deskClick('fitness');
    deskReply({rows:[{name:'总分',value:'0'}]});
    check(q('.deskRow b').innerText==='0','Zero result');
    click('[data-a=deskRead]');deskReply({issue:'format'});deskFits();
    check(q('[data-a=deskRead]')&&!q('.deskRow'),'Missing retry');
    sample=true;break;
 }
 case 'smallDone':
    check(!JSON.stringify(db).includes('纸质材料'),'Invoice data persisted');
    nav('calendar');check(q('#body').scrollWidth<=q('#body').clientWidth+1,'Calendar overflow');
    click('[data-a=layout][data-v=exams]');check(q('.examList'),'Exam overview');
    nav('home');break;
 case 'restoreOld':
    window.receive('loaded',JSON.stringify({version:1,courses:[],events:[],tasks:[],notes:[],sync:{file:{time:123}},marks:{},ranges:[],role:'bks'}));
    nav('files');check(q('#fileSearch')&&!q('.resourceRow'),'Read 1.1 cache');
    nav('services');check(q('.serviceCard'),'Old profile directory');break;
 case 'newData':{
    const test=Campus.demo();
    for(const r of [...test.courses,...test.activities,...test.files,...test.tasks])r.source='learn';
    test.files.forEach((f,n)=>f.fileId='f'+n);
    test.sync.learn={time:Date.now()};
    test.tasks[0].text='&amp;lt;p&amp;gt;请结合课堂内容，选择一个例子说明问题，并写下自己的思考。&amp;lt;/p&amp;gt;　&lt;p&gt;作业不限字数，提交前请检查附件。&lt;/p&gt;';
    test.files[0].text='<p>讲义</p><div>第八讲</div>';
    test.notes[0].source='info';test.notes[0].text='&lt;p&gt;本周通知&lt;/p&gt;&lt;script&gt;ignored()&lt;/script&gt;&lt;img src="x" onerror="ignored()"&gt;';
    test.tasks[0].id='hw:h';test.tasks[0].href='https://learn.tsinghua.edu.cn/f/wlxt/';test.tasks[0].due=Date.now()+86400000;
    test.bookings=[{id:'seat:sample',location:'文科图书馆 · 示例座位',start:Date.now(),status:'已预约'}];
    test.sync.seats={time:Date.now()};
    window.receive('loaded',JSON.stringify(test));nav('files');
    check(q('[data-a=downloadFile]'),'Download action');
    window.receive('recheck','learn');check(ongoing==='waiting','Close did not request status update');
    window.receive('syncStopped','');
    click('[data-a=resource]');check(q('.dialog [data-a=previewFile]'),'Preview');
    check(q('.schoolProse').innerText.replace(/\n+/g,'\n')==='讲义\n第八讲','File description cleanup');
    click('.dismiss');nav('courses');click('[data-a=course]');click('[data-a=courseFiles]');
    check(document.querySelectorAll('.resourceRow').length===2,'Files by course');
    nav('files');break}
 case 'newTasks':
    nav('task');click('[data-a=task][data-v="hw:h"]');
    check(q('[data-a=homework]')&&q('[data-a=homeworkDetail]'),'Official submission and attachment actions missing');
    check(q('.schoolProse').children.length===2&&q('.schoolProse').lastElementChild.textContent==='作业不限字数，提交前请检查附件。','Paragraphs not restored');
    check(!q('.schoolProse').textContent.match(/[<>]|&lt;/),'Markup leaked');
    q('#toast').hidden=true;break;
 case 'textSafety':
    click('.dismiss');nav('notes');click('[data-a=note][data-v=n0]');
    check(q('.schoolProse').textContent==='本周通知'&&!q('.schoolProse img, .schoolProse script'),'Note markup not removed');
    click('.dismiss');click('[data-a=search]');q('#query').value='自己的思考';
    q('#query').dispatchEvent(new Event('input',{bubbles:true}));
    check(q('#hits [data-v="hw:h"]'),'Plain-text search');
    click('.dismiss');nav('task');click('[data-a=task][data-v="hw:h"]');break;
 case 'attachments':{
    const area=q('#attachments');
    check(area?.getAttribute('aria-busy')==='true','Old task must fetch files');
    const files=[{key:'a',name:'实验三 · 二叉树遍历要求.pdf',group:'作业附件',size:'326 KB'},
      {key:'b',name:'实验报告模板.docx',group:'作业附件',size:'48 KB'},
      {key:'c',name:'示例数据与测试用例.zip',group:'作业附件',size:'1.2 MB'}];
    const request=area.dataset.request;
    window.receive('attachments',JSON.stringify({request:'stale',files}));
    check(!q('.attachedFile'),'Stale response applied');
    window.receive('attachments',JSON.stringify({request,files}));
    check(document.querySelectorAll('#attachments [data-a=downloadAttachment]').length===3,'Missing download buttons');
    check(q('.fileDownload').getAttribute('aria-label').includes(files[0].name),'Accessible file label');
    click('.fileDownload');
    click('.dismiss');click('[data-v="hw:h"]');
    check(q('.attachedFile')&&!q('[aria-busy=true]'),'No attachment cache');
    q('#toast').hidden=true;break;
 }
 case 'noticeFiles':{
    click('.dismiss');
    const note={...db.notes[0],id:'gg:notice',source:'learn',title:'实验课分组及教室安排',course:'数据结构',courseId:'course0',
      text:'本周实验课的分组及教室安排见附件，请提前核对。',attachmentName:'实验课分组及教室安排.xlsx',time:Date.now(),href:'https://learn.tsinghua.edu.cn/f/wlxt/'};
    db.notes.unshift(note);nav('notes');click('[data-v="gg:notice"]');
    check(q('.fileHint').textContent===note.attachmentName,'No hint before lookup');
    const request=q('#attachments').dataset.request;
    window.receive('attachments',JSON.stringify({request,files:[{key:'k',name:note.attachmentName,group:'公告附件',size:'28 KB'}]}));
    check(q('.fileDownload')&&q('.fileLabel').textContent.includes('公告附件'),'Course notice files');
    click('[data-a=star]');check(q('.fileDownload'),'Starring lost attachments');
    q('#toast').hidden=true;break;
 }
 case 'inlinePictures':{
    const note=db.notes.find(n=>n.id==='gg:notice');
    const canvas=document.createElement('canvas');
    canvas.width=1000;canvas.height=340;
    const c=canvas.getContext('2d');
    c.fillStyle='#ffffff';c.fillRect(0,0,1000,340);
    c.fillStyle='#eae5ff';c.fillRect(0,0,1000,84);
    c.font='500 33px sans-serif';
    for(const [i,t] of ['小组             时间                      展示主题','一组             09:00                      城市交通','二组             09:15                      天气变化','三组             09:30                      图书借阅'].entries()){
      c.fillStyle=i?'#302856':'#6450c0';c.fillText(t,52,54+i*82);
    }
    const data=canvas.toDataURL('image/png');
    const parts=[{text:'同学们好，展示顺序如下。'},{data,alt:'顺序表'},{text:'请提前准备。'}];
    click('[data-a=attachmentRefresh]');
    const reply={request:q('#attachments').dataset.request,files:note.attachments,parts};
    window.receive('attachments',JSON.stringify({...reply,request:'stale'}));
    check(!q('.inlinePicture'),'Stale image leak');
    window.receive('attachments',JSON.stringify(reply));
    await q('.inlinePicture img').decode();
    check(q('.inlinePicture img').naturalWidth===1000&&q('.illustrated').children[1].querySelector('img')&&q('.fileDownload'),'Mixed response missing');
    check(!JSON.stringify(db).includes('data:image')&&!JSON.stringify(note).includes('顺序表'),'Image written to course cache');
    click('.dismiss');detail('note','gg:notice');
    await q('.inlinePicture img').decode();
    check(q('.inlinePicture')&&!q('#attachments[aria-busy=true]'),'Picture lost on reopening');
    // Read another illustrated record, simulate a sync, then move the clock
    // past the revalidation interval. Never erase the old image while waiting.
    click('.dismiss');
    const second={...note,id:'gg:second',title:'第二条公告'};
    db.notes.push(second);detail('note',second.id);
    check(!q('.inlinePicture')&&q('.picturePending'),'New notice should not borrow a different picture');
    window.receive('attachments',JSON.stringify({...reply,request:q('#attachments').dataset.request}));
    click('.dismiss');db=structuredClone(db);
    const now=Date.now;
    try{
      Date.now=()=>now()+310000;
      detail('note',note.id);
      const visible=q('.inlinePicture img');
      check(visible&&q('#attachments[aria-busy=true]')&&q('#attachments').innerText.includes('后台'),'Stale image blanked');
      window.receive('attachments',JSON.stringify({request:q('#attachments').dataset.request,issue:'network'}));
      check(visible===q('.inlinePicture img')&&q('.fileDownload'),'Failed refresh discarded existing content');
      click('.attachmentRefresh');
      window.receive('attachments',JSON.stringify({...reply,request:q('#attachments').dataset.request}));
      check(visible===q('.inlinePicture img'),'Unchanged refresh replaced the image');
    }finally{Date.now=now}
    db.notes=db.notes.filter(n=>n.id!==second.id);
    await q('.inlinePicture img').decode();
    q('#toast').hidden=true;break;
 }
 case 'pictureZoom':{
    click('.inlinePicture');
    const preview=q('#pictureViewer');
    check(preview.open&&preview.querySelector('img').naturalWidth===1000,'Image preview missing');
    click('.pictureTools button');
    check(q('.pictureCanvas.zoomed').scrollWidth>q('.pictureCanvas').clientWidth,'Image cannot be zoomed');
    click('.pictureTools button');
    break;
 }
 case 'attachmentErrors':{
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));
    check(!q('#pictureViewer[open]')&&q('.inlinePicture'),'Escape should return to the original note');
    const valid=q('.inlinePicture img');
    const unsafe=()=>window.receive('attachments',JSON.stringify({request:q('#attachments').dataset.request,files:[],parts:[
      {data:'https://other.invalid/',alt:'<img src=x>'},{text:'<script>ignored()</script>'}]}));
    click('[data-a=attachmentRefresh]');
    unsafe();
    check(q('.inlinePicture img')===valid&&q('#attachments').innerText.includes('更新失败')&&!q('#detailBody script'),'Keep last usable image when the update fails');
    click('.dismiss');
    detail('note','gg:notice');
    check(q('.inlinePicture img')&&q('#attachments[aria-busy=true]'),'Retry missing after a failed image update');
    click('.dismiss');
    Attachments.forget();
    detail('note','gg:notice');
    unsafe();
    check(q('.pictureUnavailable')&&!q('#detailBody img, #detailBody script'),'Unsafe image or markup');
    click('[data-a=attachmentRefresh]');
    const stale=q('#attachments').dataset.request;
    click('.dismiss');
    const file={name:'说明与安排'.repeat(25)+' <img src=x>.pdf',key:'long',group:'通知附件',size:''};
    db.notes.unshift({...db.notes[1],id:'info:campus',source:'info',attachments:[file],attachmentsAt:1});
    detail('note','info:campus');
    const request=q('#attachments').dataset.request;
    window.receive('attachments',JSON.stringify({request:stale,files:[]}));
    window.receive('attachments',JSON.stringify({request,login:true}));
    check(q('#attachments [data-a=attachmentLogin]')&&!q('.fileDownload')&&!q('.fileLabel img')&&q('.fileLabel strong').innerText===file.name,'Expired account, cached title');
    check(q('.dialog').scrollWidth<=q('.dialog').clientWidth+1,'Long file overflows');
    click('[data-a=attachmentLogin]');
    window.receive('attachments',JSON.stringify({request:q('#attachments').dataset.request,files:[file]}));
    check(q('.fileDownload')&&q('.fileLabel strong').innerText===file.name,'Login did not return to current record');
    click('[data-a=attachmentRefresh]');
    window.receive('attachments',JSON.stringify({request:q('#attachments').dataset.request,login:false}));
    check(q('.fileDownload')&&q('.attachmentRefresh').textContent==='重试','Missing retry or offline list');
    click('.attachmentRefresh');
    window.receive('attachments',JSON.stringify({request:q('#attachments').dataset.request,files:[]}));
    check(!q('.attachedFile')&&q('#attachments').innerText.includes('暂无'),'Removed attachment still shown');
    click('.dismiss');
    const sampleHW=db.tasks.find(t=>t.id==='hw:h'),saved=structuredClone(db);
    delete sampleHW.attachments;delete sampleHW.attachmentsAt;
    sampleHW.text='';
    window.receive('schoolLogin',JSON.stringify({state:'enabled'}));
    detail('task','hw:h');
    const expired=q('#attachments').dataset.request;
    window.receive('attachments',JSON.stringify({request:expired,login:true}));
    check(ongoing==='waiting'&&q('#attachments').innerText.includes('恢复连接'),'No on-demand sign-in');
    window.receive('syncing','learn');
    window.receive('learnReady','');
    const eager=q('#attachments').dataset.request;
    check(eager!==expired&&ongoing==='learn'&&q('#attachments[aria-busy=true]'),'Waited for full school sync');
    window.receive('learnReady','');
    window.receive('synced',JSON.stringify({source:'learn',term:db.term,tasks:[sampleHW]}));
    window.receive('syncFinished','');
    const after=q('#attachments').dataset.request;
    check(after===eager&&q('#attachments').getAttribute('aria-busy')==='true','Detail restarted or failed to resume');
    window.receive('attachments',JSON.stringify({request:after,files:[{key:'x',name:'习题.pdf',group:'作业附件',size:'79.28K'}]}));
    check(!q('#detailBody').innerText.trim()&&q('.fileDownload')&&!q('.dialog').innerText.includes('请在学校页面查看正文'),'File-only assignment');
    window.receive('attachmentExpired',after);
    check(ongoing==='waiting'&&!q('.fileDownload'),'Cannot recover an expired download');
    window.receive('syncing','learn');window.receive('needLogin','learn');window.receive('syncFinished','');
    check(q('[data-a=attachmentLogin]')&&!ongoing,'No manual recovery after failed renewal');
    click('[data-a=attachmentLogin]');
    window.receive('attachments',JSON.stringify({request:q('#attachments').dataset.request,files:[],text:'补读正文 <script>ignored()</script>'}));
    check(q('#detailBody').innerText.includes('补读正文')&&!q('#detailBody script')&&!db.sync.learn.needsLogin,'Recovered description and login state');
    click('.dismiss');
    db.sync.learn.signedOut=true;
    detail('task','hw:h');
    check(!ongoing&&q('#attachments [data-a=connect]')&&!q('.fileDownload'),'Explicit logout must be respected');
    click('.dismiss');db=saved;
    window.receive('schoolLogin',JSON.stringify({state:'off'}));
    detail('task','hw:h');break;
 }
 case 'newSeats':
    click('.dismiss');nav('library');
    window.receive('availability',JSON.stringify({source:'capacity',counts:[{id:'35',free:2,total:9}],time:Date.now()}));
    check(q('.quantity b').innerText==='2','Live capacity');
    click('[data-a=filter][data-v=mine]');check(q('.record'),'Missing record');
    click('[data-a=bookingEvent]');check(q('[name=kind]').value==='event','Booking calendar');click('.dismiss');break;
 case 'newFloors':
    click('[data-a=filter][data-v=seats]');click('[data-a=floors]');
    window.receive('availability',JSON.stringify({source:'capacity',branch:'35',counts:[],floors:[{name:'一层',id:'12'}],time:Date.now()}));
    click('[data-a=floor]');window.receive('availability',JSON.stringify({source:'capacity',branch:'35',floor:'12',counts:[],date:Campus.date(Date.now()),floors:[{name:'一层',id:'12'}],sections:[{id:'54',name:'A 区',floor:'一层',free:8,total:10}],time:Date.now()}));
    check(q('.sectionCount'),'Room area');click('[data-a=area]');
    window.receive('spaces',JSON.stringify({source:'spaces',ticket:q('#seatPlan').dataset.ticket,date:Campus.date(Date.now()),section:'54',from:'19:30',end:'22:00',segment:'12',choices:[{id:'13',name:'A012'},{id:'15',name:'A023'}],spots:['A012','A023']}));
    check(document.querySelectorAll('[data-a=spot]').length===2,'Seat numbers');
    window.receive('seatMap',JSON.stringify({ticket:q('#seatPlan').dataset.ticket,section:'54',date:Campus.date(Date.now())}));
    check(q('[data-a=mapRetry]')&&q('.spotGrid button'),'Missing map fallback');
    break;
 case 'reviewSeat':
    click('[data-a=spot]');
    check(q('#direct').innerText.includes('A012')&&q('#direct').innerText.includes('一层')&&!q('#direct').dataset.request,'Seat context');
    q('#toast').hidden=true;break;
 case 'receiptSeat':
    directClick('confirm');
    check(q('#direct').dataset.request&&!q('[data-a=direct-confirm]'),'One seat request');
    click('.dismiss');check(!!q('#direct'),'Closed pending confirmation');
    directResult('changed');check(q('.directWarn'),'Stale seat error');
    directClick('back');click('[data-a=spot]');directClick('confirm');directResult('booked');
    check(q('.confirmed'),'Missing server confirmation');window.receive('syncStopped','');break;
 case 'submitWork':
    directClick('done');nav('task');click('[data-v="hw:h"]');click('[data-a=homework]');
    check(q('#workAnswer'),'Inline submission form');directClick('review');
    check(q('.directWarn'),'Allowed empty submission');
    q('#workAnswer').value='本次实验的报告与测试结果见附件。';
    q('#workAnswer').dispatchEvent(new Event('input',{bubbles:true}));
    window.receive('workFile',JSON.stringify({draft:q('#direct').dataset.draft,name:'实验三报告.pdf',size:378123,key:'local'}));
    click('.dismiss');check(q('[data-a=direct-keep]'),'Lost an unsaved draft');directClick('keep');
    check(q('#workAnswer').value.includes('实验')&&q('.workFile').innerText.includes('实验三报告.pdf'),'Lost text or file');
    q('#toast').hidden=true;break;
 case 'workReview':
    directClick('review');check(q('.reviewText')&&q('[data-a=direct-confirm]'),'Review');
    directClick('confirm');directResult('login');check(q('[data-a=direct-login]'),'Forgot login prompt');
    window.receive('authReturn');check(!q('#direct').dataset.request,'Automatic replay');
    directClick('edit');check(q('#workAnswer').value.includes('实验'),'Lost draft on login');
    directClick('review');break;
 case 'roomList':{
    directClick('confirm');directResult('unknown');
    window.receive('syncStopped','');
    check(q('.uncertain')&&!q('[data-a=direct-confirm]'),'Unknown must not replay');
    directClick('done');nav('library');click('[data-a=service][data-v=room]');
    directResult('ok',{kinds:[{id:'1',name:'北馆 · 单人研读间'}]});
    const choices=['301','302','303','305'].map(id=>({id,name:'研读间 '+id,area:'北馆三层',min:60,max:240,from:'08:00',end:'22:00',busy:[]}));
    directResult('ok',{choices});
    check(document.querySelectorAll('.roomRow').length===4,'Room options');
    q('#roomDate').value=Campus.add(Campus.date(Date.now()),1);q('#roomDate').dispatchEvent(new Event('change',{bubbles:true}));
    const day=q('#roomDate').value;
    const slots=(...pairs)=>pairs.map(([a,b])=>({start:Campus.at(day,a),end:Campus.at(day,b)}));
    choices[0].busy=slots(['09:30','11:00'],['14:00','16:30'],['19:30','21:00']);
    choices[1].busy=slots(['08:00','10:00'],['12:00','14:00'],['15:30','18:30']);
    choices[2].busy=slots(['10:00','12:30'],['13:00','14:30'],['18:00','20:00']);
    choices[3].busy=slots(['08:00','12:00'],['12:00','22:00']);
    directResult('ok',{choices});
    check(document.querySelectorAll('.roomTrack').length===4&&document.querySelectorAll('.roomTrack .busy').length===10,'Occupied bars');
    check(q('.noSlot')&&!q('.roomRow:last-child .slot.free'),'No booking when full');
    check(q('.dialog').scrollWidth<=q('.dialog').clientWidth+1,'Bar width');
    check(q('.roomBoard .roomRows').clientHeight>150,'Scrollable schedule');
    directClick('day');check(q('#direct').dataset.request,'Manual refresh must bypass cache');directResult('ok',{choices});
    q('#roomDate').value=Campus.date(Date.now());q('#roomDate').dispatchEvent(new Event('change',{bubbles:true}));
    check(!q('#direct').dataset.request,'Day cache');
    q('#roomDate').value=day;q('#roomDate').dispatchEvent(new Event('change',{bubbles:true}));
    check(!!q('.roomTrack .busy')&&!q('#direct').dataset.request,'Day cache restores occupancy');
    q('#toast').hidden=true;break;
 }
 case 'roomTime':
    document.querySelectorAll('.roomTrack button.slot.free')[1].click();
    check(q('#roomFrom').value==='11:00'&&q('#roomEnd').value==='12:00','Select a specific gap');
    check(q('#roomPreview .roomTrack .picked'),'Selection highlight');
    q('#roomEnd').value='14:30';q('#roomEnd').dispatchEvent(new Event('input',{bubbles:true}));
    check(!q('#roomPreview .roomTrack .picked'),'Invalid highlight');
    directClick('review');check(q('.directWarn')&&!q('[data-a=direct-confirm]'),'Block overlap');
    directClick('roomBack');document.querySelectorAll('.roomTrack button.slot.free')[1].click();
    break;
 case 'roomConfirm':
    directClick('review');check(q('[data-a=direct-confirm]'),'Room review');break;
 case 'roomCancel':
    directClick('confirm');directResult('booked');directClick('result');
    directResult('ok',{records:[{id:'uuid1',name:'研读间 301',start:Date.now()+3600000,end:Date.now()+7200000,own:true}]});
    check(q('.roomRow .booking-reserved')?.textContent==='已预约','Room management shows reserved status');
    directClick('cancelRoom');check(q('#direct').innerText.includes('释放'),'Cancellation review');
    directClick('confirm');directResult('cancelled');check(q('.confirmed'),'Room cancellation');directClick('done');
    nav('settings');break;
 case 'restore':click('[data-a=search]');check(document.body.innerText.includes('日历测试'),'cache after reload');click('.dismiss');nav('settings');break;
 case 'unifiedLogin':{
    if(q('.dismiss'))click('.dismiss');
    window.receive('loaded',JSON.stringify(Campus.fresh()));
    click('header .primary');click('.dialog .joinSchool');
    check(q('.dialog .joinSchool').disabled&&ongoing==='waiting'&&SyncPlan.connected(db).length===5,'One request connects all five sources');
    for(const source of ['learn','info','seats','rooms','registrar']){
      window.receive('syncing',source);
      if(source==='seats'||source==='rooms'){
        const start=Date.now()+3600000;
        window.receive('synced',JSON.stringify({source,bookings:[{id:source,location:source==='seats'?'北馆 · 016':'研读间 A',start,end:start+3600000,status:'已预约'}]}));
      }else window.receive('syncFailed',source);
    }
    window.receive('syncFinished');
    click('.dismiss');nav('library');click('[data-a=filter][data-v=mine]');
    check(document.querySelectorAll('.bookingGroup').length===2&&q('#body').innerText.includes('北馆 · 016')&&q('#body').innerText.includes('研读间 A'),'Independent synced records '+JSON.stringify([q('#body').innerText.slice(0,230),db.bookings.length,db.sync]));
    break;
 }
 case 'bookingColors':{
    nav('library');click('[data-a=filter][data-v=mine]');
    const now=Date.now(),hour=3600000;
    const rows=['待签到','使用中','已使用','已取消','违约','待确认（新状态）'];
    db.bookings=[{id:'room:1',source:'rooms',location:'文科馆 · 研读间 A',start:now+24*hour,end:now+27*hour,status:'已预约'},
      ...rows.map((status,i)=>({id:'seat:'+i,location:('北馆 · 阅览座位 '+(101+i)),source:'seats',status,
      start:now-(i===0?-1:(i-1)*24+1)*hour,end:now-(i===0?-4:(i-1)*24-2)*hour}))];
    render();q('#toast').hidden=true;
    const badges=[...document.querySelectorAll('.record .bookingStatus')];
    const colors=badges.map(b=>getComputedStyle(b).backgroundColor);
    check(badges.length===7&&new Set(colors.slice(0,6)).size===6,'Six distinct booking colors');
    check(badges.every((b,i)=>b.textContent===(i===0?'已预约':rows[i-1])),'Keep original status text');
    check(badges[6].classList.contains('booking-neutral'),'Neutral unknown status');
    check(CampusTools.bookingBadge({end:now-1},true).includes('已结束'),'Past room');
    check(CampusTools.bookingBadge({status:'未签到'}).includes('booking-pending'),'Not checked in');
    check(!CampusTools.bookingBadge({status:'<img src=x>'}).includes('<img'),'Escape unknown status');
    check([...document.querySelectorAll('.record')].every(el=>el.scrollWidth<=el.clientWidth+1),'Record overflow');
    break;
 }
 case 'examGroup':{
    const fixture=Campus.fresh();
    fixture.term={name:'示例学期',start:'2026-09-12',end:'2027-02-14'};
    fixture.sync.registrar={time:Date.now(),requestedRanges:[['2026-09-12','2027-02-14']],learnCalendar:true};
    for(let i=0;i<5;i++){
      const day='2027-01-'+['05','06','07','09','11'][i],start=Campus.at(day,['19:00','09:00','14:30','09:00','14:30'][i]);
      for(let j=0;j<[5,1,4,2,2][i];j++){
        fixture.events.push({source:'registrar',title:['数据结构','线性代数','大学物理','人工智能导论','程序设计基础'][i],id:i+'.'+j,
          type:'考试',start,end:start+7200000,location:'三教 '+(2101+j)});
      }
    }
    for(const [ix,d,h] of [[0,'28','08:00'],[1,'29','09:50'],[2,'30','13:30'],[3,'31','08:00'],[4,'28','15:20']]){
      const start=Campus.at('2026-12-'+d,h);
      fixture.events.push({source:'registrar',id:'cl'+ix,title:['线性代数','数据结构','大学物理','人工智能导论','程序设计基础'][ix],type:'课表',start,end:start+5700000,location:'三教 '+(1101+ix)});
    }
    window.receive('loaded',JSON.stringify(fixture));
    nav('calendar');click('[data-v=exams]');
    check(document.querySelectorAll('.examList .examDate').length===5,'Five exams for fourteen rooms');
    check(q('#body').scrollWidth<=q('#body').clientWidth+1,'Exam overflow');
    q('#toast').hidden=true;
    break;
 }
 case 'examRooms':
    click('.examList .row');
    check(document.querySelectorAll('.examRooms button').length===5,'All rooms visible');
    click('.examRooms button');check(q('.examRooms .selected'),'Room marked');
    break;
 case 'academicDays':
    click('[data-a=markRoom][data-v="-1"]');check(!q('.examRooms .selected'),'Clear room');
    click('.dismiss');click('[data-v=almanac]');
    check(q('#body').innerText.includes('国庆节')&&q('#body').innerText.includes('本科生寒假'),'Published holidays');
    break;
 case 'academicWeek':
    [...document.querySelectorAll('.examList .row')].find(b=>b.innerText.includes('元旦')).click();
    click('[data-a=showWeek]');
    check(q('.allDay').innerText.includes('元旦')&&document.querySelectorAll('.weekgrid .block').length===5,'Timed lessons with holiday');
    check(q('#body').scrollWidth<=q('#body').clientWidth+1,'Small timetable overflow');
    break;
 case 'welcome':{
    const fixture=Campus.demo();
    fixture.sync.learn={time:Date.now(),studentName:'林知夏'};
    window.receive('loaded',JSON.stringify(fixture));nav('home');q('#toast').hidden=true;
    check(q('.hero h3').textContent.endsWith('，林知夏'),'Personal greeting');
    check(q('.brand').textContent==='THUlink'&&q('aside').scrollWidth<=q('aside').clientWidth+1,'Compact sidebar');
    break;
 }
 case 'skyDay':{
    const saved=Date.now,dayStart=Campus.at(today());
    const scene=q('#scene');
    try{
      for(const [label,solar,x,greeting] of [
        ['05:59:59',false,900,'夜深了'],['06:00:00',true,140,'早上好'],
        ['09:00:00',true,330,'早上好'],['12:00:00',true,520,'中午好'],
        ['17:59:59',true,900,'下午好'],['18:00:00',false,140,'晚上好'],
        ['23:59:59',false,520,'晚上好'],['00:00:00',false,520,'夜深了'],
        ['14:30:37',true,679,'下午好']
      ]){
        const [h,m,s]=label.split(':').map(Number);
        Date.now=()=>dayStart+(h*3600+m*60+s)*1000;
        render();
        check(q('#digital').textContent===label&&q('#campusTime').dateTime===label,'Seven-segment clock '+label);
        check(q('.hero h3').textContent===greeting+'，林知夏','Greeting '+label);
        check((q('#solar').style.display!=='none')===solar&&(q('#lunar').style.display==='none')===solar,'Wrong orb '+label);
        check(Math.abs(q('#orb').transform.baseVal[0].matrix.e-x)<1,'Orbit '+label);
        check(q('#scene')===scene&&document.querySelectorAll('#digital .digit').length===6,'Reused clock');
        check(q('.stats').getBoundingClientRect().right<q('#scene').getBoundingClientRect().left+25,'Stats cover the gate');
        check(q('#digital').getBoundingClientRect().width>90,'Clock too small');
      }
    }finally{Date.now=saved}
    break;
 }
 case 'skyNight':{
    const saved=Date.now,midnight=Campus.at(today());
    try{
      Date.now=()=>midnight+21*3600000+45*60000+8000;
      render();
      check(q('.hero.nightClock')&&q('#digital').textContent==='21:45:08','Moonlight');
      check(q('#digital .digit .current path').getTotalLength()>0,'Visible seven-segment paths');
    }finally{Date.now=saved}
    break;
 }
 case 'skyReturn':{
    click('.stats button');
    check(active==='calendar'&&!q('#digital'),'Calendar shortcut, clock unmounted');
    nav('home');
    check(document.querySelectorAll('#scene').length===1&&q('#campusTime').dateTime.startsWith(Campus.clock(Date.now())),'Clock resync');
    break;
 }
 case 'erase':nav('settings');click('[data-a=erase]');click('[data-a=ok]');break;
 case 'end':
    click('[data-a=search]');q('#query').value='数据结构';q('#query').dispatchEvent(new Event('input',{bubbles:true}));check(q('#hits strong').textContent==='数据结构','Search');click('.dismiss');
    click('[data-a=add]');q('[name=title]').value='测试个人待办';q('[name=date]').value='2034-04-01';q('#item').requestSubmit();
    check(document.body.innerText.includes('测试个人待办'),'Local add');
    click('[data-a=task]');click('[data-a=edit]');q('[name=title]').value='修改待办';q('#item').requestSubmit();
    check(document.body.innerText.includes('修改待办'),'Edit local');
    click('[data-a=task]');click('[data-a=remove]');click('[data-a=ok]');
    check(!document.body.innerText.includes('修改待办'),'Remove local');
    window.receive('import','BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:日历测试\nDTSTART:20260410T080000\nDTEND:20260410T093500\nEND:VEVENT\nEND:VCALENDAR');
    click('[data-a=ok]');check(document.body.innerText.includes('日历测试'),'Import');
    break;
}
if(['files','library','services','small'].includes(stage))q('#toast').hidden=true;
check(q('#body').scrollWidth<=q('#body').clientWidth+1,'Horizontal overflow');
check(q('aside').scrollHeight<=q('aside').clientHeight+1,'Sidebar overflow');
return 'dimensions '+window.innerWidth+' / '+window.innerHeight+' overflow '+(q('#body').scrollHeight-q('#body').clientHeight)+'x'+(q('#body').scrollWidth-q('#body').clientWidth)+
  (stage==='deskRoomCache'?' 423-room cache click to layout '+window.roomCacheTime+' ms':'');
