'use strict';
// Run only in the school's student-calendar view. FullCalendar's documented
// clientEvents API is in the page world. No native message handler is installed.
// Only these projected fields cross to the isolated reader for validation.
async function readCalendarView(windows){
  const current=()=>location.origin==='https://learn.tsinghua.edu.cn'&&
    location.pathname.replace(/\/$/,'')==='/f/wlxt/calendar/student/view';
  if(!current()||!Array.isArray(windows)||windows.length>10)return null;
  const months=new Set();
  for(const [a,b] of windows){
    if(![a,b].every(d=>/^\d{4}-\d\d-\d\d$/.test(d)))return null;
    months.add(a.slice(0,7));months.add(b.slice(0,7));
  }
  if(!months.size||months.size>9)return null;
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  // Work within the native refresh deadline, even when the Mac is busy.
  // Return completed months if a subsequent month stalls.
  const budget=Date.now()+65000;
  let jq,widget,root;
  for(let n=0;n<25;n++){
    jq=window.jQuery||window.$;
    if(typeof jq?.fn?.fullCalendar==='function'){
      root=document.querySelector('#calendar.fc,.fc.fc-ltr,.fc.fc-rtl,#calendar');
      if(root){
        const obj=jq(root);
        if(Array.isArray(obj.fullCalendar('clientEvents'))&&obj.fullCalendar('getDate')){
          widget=obj;break;
        }
      }
    }
    await wait(160);
  }
  if(!widget)return null;
  const call=(...args)=>widget.fullCalendar(...args);
  const stamp=v=>{
    // Some versions of the school page install Date.prototype.format
    // with a different format grammar than Moment. Native dates come first.
    if(v instanceof Date&&isFinite(+v)){
      const pad=x=>String(x).padStart(2,'0');
      return v.getFullYear()+'-'+pad(v.getMonth()+1)+'-'+pad(v.getDate())+' '+pad(v.getHours())+':'+pad(v.getMinutes())+':'+pad(v.getSeconds());
    }
    if(typeof v?.format==='function')return v.format('YYYY-MM-DD HH:mm:ss');
    return typeof v==='string'?v.slice(0,40):'';
  };
  const text=(s,n=200)=>typeof s==='string'?s.trim().slice(0,n):'';
  const original=call('getDate'),view=call('getView')?.name;
  const oldDate=original?.clone?original.clone():new Date(+original);
  const result=[];
  const shift=(key,delta)=>{
    const [year,month]=key.split('-').map(Number);
    return stamp(new Date(year,month-1+delta,15,12)).slice(0,7);
  };
  const go=key=>{
    const previous=stamp(call('getDate')).slice(0,7);
    // Some versions only attach their feed loader to the visible month controls.
    const side=shift(previous,1)===key?'next':shift(previous,-1)===key?'prev':'';
    const control=side&&root.querySelector?.('.fc-button-'+side+',.fc-'+side+'-button');
    if(control&&!control.disabled&&control.getClientRects().length&&['BUTTON','SPAN'].includes(control.tagName)){
      control.click();
      if(stamp(call('getDate')).startsWith(key))return;
    }
    const [year,month]=key.split('-').map(Number);
    call('gotoDate',new Date(year,month-1,15,12));
  };
  const snapshot=async key=>{
    // Let the school's own change-of-month callback finish. A newly selected
    // date alone doesn't tell us whether the new events have arrived yet.
    const until=Math.min(budget,Date.now()+8200);
    for(let n=0;n<30&&Date.now()<until;n++){
      await wait(n===0?680:270);
      if(!current()||stamp(call('getDate')).slice(0,7)!==key)return null;
      if(jq.active>0)continue;
      const list=call('clientEvents');
      if(!Array.isArray(list)||list.length>2500)return null;
      const rows=list.filter(e=>e&&stamp(e.start).startsWith(key)).map(e=>({
        title:text(e.title||e.nr),start:stamp(e.start),end:stamp(e.end),allDay:e.allDay===true,
        location:text(e.location||e.dd||e.place||e.address||e.room||e.jsmc||e.jas||e.classroom),
        type:text(e.fl||e.type||e.category,30),color:text(e.backgroundColor||e.color,36)
      }));
      if(rows.some(r=>!r.allDay&&r.end)||n>=4)return rows;
    }
    return null;
  };
  try{
    if(view&&view!=='month')call('changeView','month');
    for(const key of [...months].sort()){
      if(!current()||Date.now()>=budget)break;
      if(stamp(call('getDate')).slice(0,7)!==key)go(key);
      let rows=await snapshot(key),confirmedEmpty=false;
      if(rows&&Date.now()<budget&&!rows.some(r=>!r.allDay&&r.end)){
        if(root.querySelector?.('.fc-button-prev,.fc-prev-button')){
          const prior=shift(key,-1);
          go(prior);
          await wait(360);
          if(!current()||stamp(call('getDate')).slice(0,7)!==prior)break;
          go(key);
        }else call('refetchEvents');
        const retry=await snapshot(key);
        confirmedEmpty=rows.length===0&&retry?.length===0;
        if(retry?.length)rows=retry;
      }
      if(rows)result.push({key,rows,confirmedEmpty});
    }
  }finally{
    if(current()){
      if(view&&view!=='month')call('changeView',view);
      call('gotoDate',oldDate);
    }
  }
  return JSON.stringify(result);
}
if(typeof module!=='undefined')module.exports=readCalendarView;
