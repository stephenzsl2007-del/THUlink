'use strict';
// All times and geometry are derived from one Beijing date. Occupied intervals
// are clipped and merged before calculating free gaps, including mid-slot starts.
const RoomTimes=(()=>{
  const minute=60000;
  const time=(day,hm)=>Date.parse(day+'T'+hm+':00+08:00');
  const hhmm=t=>new Date(t+8*3600000).toISOString().slice(11,16);
  function dayView(day,r,now=Date.now()){
    const start=time(day,r.from),end=time(day,r.end);
    const busy=[];
    for(const t of r.busy.slice().sort((a,b)=>a.start-b.start)){
      const a=Math.max(t.start,start),b=Math.min(t.end,end);
      if(!(b>a))continue;
      const last=busy[busy.length-1];
      if(last&&a<=last.end)last.end=Math.max(b,last.end);
      else busy.push({start:a,end:b});
    }
    const segments=[];
    const add=(a,b,type)=>{if(b>a)segments.push({start:a,end:b,type})};
    let cursor=start;
    for(const slot of busy){
      add(cursor,slot.start,'free');
      add(slot.start,slot.end,'busy');
      cursor=slot.end;
    }
    add(cursor,end,'free');
    for(const part of segments){
      if(part.type!=='free')continue;
      const soon=Math.ceil(Math.max(part.start,now+1)/minute)*minute;
      const quarter=Math.ceil(soon/(15*minute))*15*minute;
      const duration=r.min*minute;
      const suggestion=quarter+duration<=part.end?quarter:soon;
      if(suggestion+duration<=part.end)part.next=suggestion;
    }
    return {start,end,busy,segments,now,next:segments.find(s=>s.next)?.next};
  }
  function axis(views){
    const start=Math.min(...views.map(v=>v.start)),end=Math.max(...views.map(v=>v.end));
    const hour=minute*60;
    const step=([1,2,3,4].find(n=>(end-start)/(n*hour)<=7)||4)*hour;
    const ticks=[start];
    for(let t=Math.ceil(start/step)*step;t<end;t+=step)
      if(t-start>=step*.72&&end-t>=step*.72)ticks.push(t);
    ticks.push(end);
    const percent=t=>Math.min(100,Math.max(0,100*(t-start)/(end-start)));
    return {start,end,ticks,percent};
  }
  function valid(day,r,from,end,now=Date.now()){
    if(!from||!end)return false;
    const a=time(day,from),b=time(day,end),duration=(b-a)/minute;
    return a>now&&a>=time(day,r.from)&&b<=time(day,r.end)&&duration>=r.min&&duration<=r.max
      && !r.busy.some(t=>t.start<b&&t.end>a);
  }
  return {dayView,axis,valid,hhmm};
})();
if(typeof module!=='undefined')module.exports=RoomTimes;
