'use strict';
// Only called for an action initiated in the local UI, never by a timer.
// No cookies, session strings, or personal identifiers are returned to the app.
async function runSchoolTask(op,x){
  const seat='https://seat.lib.tsinghua.edu.cn',cab='https://cab.lib.tsinghua.edu.cn';
  const page=new URL(location.href);
  const code=s=>({code:s});
  const digits=v=>/^[1-9]\d{0,12}$/.test(String(v));
  const hm=v=>typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
  const clock=t=>new Date(t+28800000).toISOString();
  const date=n=>clock(Date.now()+n*86400000).slice(0,10);
  const short=v=>String(v??'').replace(/[\x00-\x1f]/g,' ').trim().slice(0,100);
  const fail=s=>{throw Object.assign(Error(),{reason:s})};
  let attempted=false;
  const write=['submit','seat','roomBook','roomCancel','seatCancel'].includes(op);
  if(write&&x.reviewed!==true)return code('blocked');
  if(op==='submit'){
    if(page.origin!=='https://learn.tsinghua.edu.cn')return code('login');
    try{
      const perform=typeof schoolAction==='undefined'?require('./actions'):schoolAction;
      return code(await perform('submit',x));
    }catch{return code('unavailable')}
  }
  async function request(path,body,html=false){
    const address=new URL(path,page.origin);
    if(address.origin!==page.origin||location.origin!==page.origin)fail('blocked');
    if(body){
      if(attempted||!['roomBook','roomCancel'].includes(op))fail('blocked');
      attempted=true;
    }
    const r=await fetch(address.href,{
      credentials:'same-origin',mode:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000),
      method:body?'POST':'GET',...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})
    });
    if(r.status===401||r.status===403)fail('login');
    if(!r.ok)fail('unavailable');
    return html?r.text():r.json();
  }
  async function until(test,limit=7000){
    const end=Date.now()+limit;
    do{
      const result=test();
      if(result)return result;
      await new Promise(resolve=>setTimeout(resolve,150));
    }while(Date.now()<end);
    return null;
  }
  const visible=el=>el&&el.getClientRects().length>0;
  const loggedOut=()=>[...document.querySelectorAll('.login-btn')].some(el=>visible(el)&&/登录|login/i.test(el.textContent));
  const dialogs=()=>[...document.querySelectorAll('.ui-dialog,[role=dialog]')].filter(visible);
  function confirmButton(content){
    const dialog=content.closest('.ui-dialog,[role=dialog]');
    const buttons=[...(dialog?.querySelectorAll('button')||[])].filter(b=>visible(b)&&!b.disabled&&b.textContent.trim()==='确定');
    return buttons.length===1?buttons[0]:null;
  }
  async function seatBooking(){
    if(page.origin!==seat||!['/web/seat3','/home/web/seat3'].includes(page.pathname))fail('login');
    if(![x.section,x.floor,x.segment,x.seatId].every(digits)||!hm(x.from)||!hm(x.end)||
      ![date(0),date(1)].includes(x.date)||x.from>=x.end)fail('changed');
    const selection={area:x.section,segment:x.segment,day:x.date,startTime:x.from,endTime:x.end};
    if(!Object.entries(selection).every(([k,v])=>page.searchParams.get(k)===v))fail('changed');
    if(loggedOut())fail('login');
    // Respect the library's published in-person-only areas. A missing rule
    // or an unrecognizable floor is not permission to book.
    const rules=await request('/web/seat2/area/'+x.floor+'/day/'+x.date,null,true);
    const excluded=rules.match(/\bwebdisable\s*=\s*\[([\d,\s]*)\]/);
    if(!excluded||excluded[1].split(',').map(Number).includes(+x.section))fail('onsite');
    const areas=(await request('/api.php/areas/'+x.floor+'/date/'+x.date)).data?.list?.childArea;
    const area=areas?.find(a=>String(a.id)===x.section&&Number(a.isValid)===1);
    if(!area||short(area.name)!==x.sectionName||Number(area.type)!==1||(area.area_times?.status!=null&&Number(area.area_times.status)===0))fail('changed');
    const slots=(await request('/api.php/areadays/'+x.section)).data?.list;
    const slot=slots?.find(s=>s.day===x.date&&String(s.id)===x.segment);
    const start=String(slot?.startTime?.date).slice(11,16);
    if(!slot||!hm(start)||String(slot.endTime?.date).slice(11,16)!==x.end||start>x.from||
       (x.date===date(0)&&clock(Date.now()).slice(11,16)>=x.end))fail('changed');
    const rows=(await request('/api.php/spaces_old?'+new URLSearchParams(selection))).data?.list;
    const matches=rows?.filter(n=>String(n.id)===x.seatId&&short(n.name)===x.name&&Number(n.status)===1);
    if(matches?.length!==1)fail('changed');
    const nodes=await until(()=>document.querySelector('li.seat[data-no]'));
    if(!nodes)fail(loggedOut()?'login':'unavailable');
    const seats=[...document.querySelectorAll('li.seat[data-no]')].filter(a=>a.getAttribute('data-no')===x.seatId);
    if(seats.length!==1||loggedOut())fail(loggedOut()?'login':'changed');
    const data=JSON.parse(seats[0].getAttribute('data-data'));
    if(+data.status!==1||String(data.id)!==x.seatId||short(data.name)!==x.name||
        (data.area_id!=null&&String(data.area_id)!==x.section))fail('changed');
    // Use the university's own booking control. It owns authentication and
    // handles the request. Never supply account or authorization parameters.
    seats[0].click();
    const confirmation=await until(()=>[...document.querySelectorAll('.bookTipInfo')].find(visible),3200);
    if(!confirmation)fail(loggedOut()?'login':'unavailable');
    const when=confirmation.querySelector('.book-times')?.textContent||'';
    const where=confirmation.querySelector('.book-spaces')?.textContent||'';
    const number=short(data.no||data.name);
    const times=when.match(/\d{2}:\d{2}/g)||[];
    const timeText=when.trim();
    const timeMatches=timeText ? when.includes(x.date)&&times[0]===x.from&&times[1]===x.end :
      !document.querySelector('.current-book-time')&&location.href===page.href;
    if(!timeMatches||!where.includes(x.sectionName)||
      !number||!where.replace(/\s/g,'').endsWith('-'+number.replace(/\s/g,'')+'号座位'))fail('changed');
    const button=confirmButton(confirmation);
    if(!button||!visible(confirmation))fail('blocked');
    attempted=true;
    button.click();
    const outcome=await until(()=>{
      const success=[...document.querySelectorAll('.bookTipInfo')].find(b=>b!==confirmation&&visible(b)&&b.textContent.includes('预约成功'));
      if(success)return 'booked';
      if(dialogs().some(b=>/已被预约|已被预定|预约失败|座位不可用|无法预约|不可重复预约/.test(b.textContent)))return 'rejected';
    },15000);
    return code(outcome||'unknown');
  }
  async function seatCancellation(){
    if(page.origin!==seat||!page.pathname.startsWith('/user/index/book'))fail('login');
    if(!/^[\w.-]{1,100}$/.test(x.order))fail('blocked');
    const parse=typeof seatRecordCells==='function'?seatRecordCells:require('./seat-row');
    const matches=[...document.querySelectorAll('table tbody tr')].map(tr=>({tr,data:parse(tr,tr.closest('table'))})).filter(r=>r.data?.order===x.order);
    if(matches.length!==1)fail('changed');
    const {tr,data}=matches[0];
    if(!Number.isFinite(x.start)||epoch(data.start)!==x.start||data.location!==x.location||data.status!==x.status)fail('changed');
    const options=[...tr.querySelectorAll('a,button')].filter(b=>visible(b)&&!b.disabled&&/^取消预约$/.test(b.innerText.trim()));
    if(options.length!==1)fail('changed');
    attempted=true;
    options[0].click();
    let confirmed=false;
    const outcome=await until(()=>{
      if(/已取消/.test(tr.cells[data.statusIndex]?.innerText))return 'cancelled';
      for(const d of dialogs()){
        if(/取消成功|成功取消/.test(d.textContent))return 'cancelled';
        if(/取消失败|无法取消/.test(d.textContent))return 'rejected';
        if(!confirmed&&/(确定|是否|确认).{0,15}取消.{0,10}预约/.test(d.textContent)){
          const button=confirmButton(d);
          if(button){confirmed=true;button.click()}
        }
      }
    },12000);
    return code(outcome||'unknown');
  }
  async function roomRequest(route,body){
    const result=await request('/ic-web/'+route,body);
    if(result?.code!==0){
      if(/登录|登陆|认证|未授权/.test(result?.message||''))fail('login');
      if(/验证|校验码/.test(result?.message||''))fail('verify');
      if(!Number.isInteger(result?.code))fail('unavailable');
      fail(body?'rejected':'unavailable');
    }
    if(body&&result.data===false)fail('rejected');
    return result.data;
  }
  const dayOK=v=>Array.from({length:7},(_,i)=>date(i)).includes(v);
  const epoch=v=>{
    if(/^\d{13}$/.test(v))return +v;
    if(typeof v!=='string'||!/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?$/.test(v))return NaN;
    return Date.parse(v.replace(' ','T')+(/(Z|[+-]\d\d:\d\d)$/.test(v)?'':'+08:00'));
  };
  const range=(a,b)=>({start:epoch(a),end:epoch(b)});
  async function rooms(){
    if(page.origin!==cab||page.pathname!=='/')fail('login');
    // Only anonymous read-only resources are queried concurrently. The
    // requesting student's session must still be valid before returning data.
    const browse=op==='roomList'||op==='roomDay';
    if(op==='roomDay'&&(!dayOK(x.date)||!digits(x.kind)))fail('blocked');
    const resource=()=>roomRequest('reserve?sysKind=1&resvDates='+x.date.replaceAll('-','')+'&kindIds='+x.kind);
    const [me,rows]=await Promise.all([
      roomRequest('auth/userInfo').then(account=>{if(!digits(account?.accNo))fail('login');return account}),
      browse?(op==='roomList'?roomRequest('roomDevice/roomInfos'):resource()):null
    ]);
    if(op==='roomList'){
      const data=rows;
      if(!Array.isArray(data))fail('unavailable');
      return {code:'ok',kinds:data.filter(k=>digits(k.kindId)&&!/论文|团体|多人|研讨/.test(k.kindName))
        .map(k=>({id:String(k.kindId),name:short(k.kindName)}))};
    }
    if(op==='roomRecords'||op==='roomCancel'){
      const result=await roomRequest('reserve/resvInfo?needStatus=8454&orderKey=gmt_create&orderModel=desc&beginDate='+date(0)+'&endDate='+date(6));
      if(!Array.isArray(result))fail('unavailable');
      const records=result.map(r=>({id:short(r.uuid),name:short(r.resvDevInfoList?.[0]?.devName),...range(r.resvBeginTime,r.resvEndTime),
        own:!!me.pid&&String(r.logonName)===String(me.pid)&&r.resvDevInfoList?.length===1&&
          !/论文|团体|多人|研讨/.test(r.resvDevInfoList[0].kindName)&&r.resvMemberInfoList?.length===1}));
      if(op==='roomRecords')return {code:'ok',records:records.filter(r=>Number.isFinite(r.start)&&r.end>r.start&&r.name)};
      const selected=records.filter(r=>r.id===x.uuid&&r.start===x.start&&r.end===x.end&&r.name===x.name&&r.own&&r.start>Date.now());
      if(selected.length!==1||!/^[\w-]{1,100}$/.test(x.uuid))fail('changed');
      await roomRequest('reserve/delete',{uuid:x.uuid});
      return code('cancelled');
    }
    if(!['roomDay','roomBook'].includes(op)||!dayOK(x.date)||!digits(x.kind))fail('blocked');
    const data=browse?rows:await resource();
    if(!Array.isArray(data))fail('unavailable');
    const timeOf=v=>String(v||'').match(/(?:^|[ T])(\d\d:\d\d)/)?.[1];
    const choices=[];
    for(const row of data){
      if(!digits(row.devId)||String(row.kindId)!==x.kind||+row.minUser!==1||+row.maxUser!==1||
        /论文|团体|多人|研讨/.test(row.kindName)||!Array.isArray(row.resvInfo))continue;
      const from=timeOf(row.openStart),end=timeOf(row.openEnd);
      const min=+row.resvRule?.minResvTime,max=+row.resvRule?.maxResvTime;
      const busy=row.resvInfo.map(t=>range(t.startTime,t.endTime));
      if(!short(row.devName)||!hm(from)||!hm(end)||!(from<end)||!(min>0&&max>=min)||busy.some(t=>!(t.end>t.start)))continue;
      choices.push({id:String(row.devId),name:short(row.devName),area:short(row.labName||row.roomName),min,max,from,end,busy});
    }
    if(op==='roomDay')return {code:'ok',choices};
    const match=choices.filter(r=>r.id===x.room&&r.name===x.name&&r.area===x.area);
    const r=match[0];
    if(match.length!==1||!hm(x.from)||!hm(x.end)||x.from<r.from||x.end>r.end)fail('changed');
    const start=x.date+' '+x.from,end=x.date+' '+x.end;
    const times=range(start,end),duration=(times.end-times.start)/60000;
    if(!(times.start>Date.now()&&duration>=r.min&&duration<=r.max)||r.busy.some(t=>times.start<t.end&&times.end>t.start))fail('changed');
    await roomRequest('reserve',{sysKind:1,appAccNo:me.accNo,memberKind:1,resvBeginTime:start,resvEndTime:end,
      testName:'',resvKind:2,resvProperty:0,appUrl:'',resvMember:[me.accNo],resvDev:[Number(r.id)],memo:'',addServices:[]});
    return code('booked');
  }
  try{
    if(op==='seat')return await seatBooking();
    if(op==='seatCancel')return await seatCancellation();
    if(['roomList','roomDay','roomBook','roomRecords','roomCancel'].includes(op))return await rooms();
    return code('blocked');
  }catch(e){
    if(attempted&&!['login','verify','rejected'].includes(e?.reason))return code('unknown');
    return code(e?.reason||'unavailable');
  }
}
if(typeof module!=='undefined')module.exports=runSchoolTask;
