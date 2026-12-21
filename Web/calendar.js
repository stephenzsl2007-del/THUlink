'use strict';
const CalendarFile = (()=>{
  const C=typeof Campus!=='undefined'?Campus:require('./model');
  const {day,at,date,add,monday,dow}=C;
  const clean = v=>(v||'').replace(/\\([\\,;nN])/g,(_,x)=>/[nN]/.test(x)?'\n':x).trim();
  function stamp(v){
    if(!v)return NaN;
    const a=v.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/i);
    if(!a)return NaN;
    let [,y,m,d,h='00',mi='00',s='00',z]=a;
    const ds=y+'-'+m+'-'+d;
    const time=Date.parse(ds+'T'+h+':'+mi+':'+s+(z?'Z':'+08:00'));
    return Number.isFinite(time)&&date(at(ds))===ds?time:NaN;
  }
  function unpack(text){
    if(!/BEGIN:VCALENDAR/i.test(text))throw Error('没有找到有效的 iCalendar 日历。');
    let rows=[],item,alarm=false;
    for(const l of text.replace(/\r\n?/g,'\n').replace(/\n[ \t]/g,'').split('\n')){
      const ix=l.indexOf(':');if(ix<=0)continue;
      const [key,...params]=l.slice(0,ix).toUpperCase().split(';'),v=l.slice(ix+1).trim();
      if(key==='BEGIN'&&/^(VEVENT|VTODO)$/.test(v)){item={kind:v};alarm=false;continue}
      if(!item)continue;
      if(v==='VALARM'){alarm=key==='BEGIN';continue}
      if(alarm)continue;
      if(key==='END'&&v===item.kind){rows.push(item);item=null;continue}
      if(params.some(x=>x.startsWith('TZID=')&&!/^TZID="?(ASIA\/(SHANGHAI|CHONGQING|HONG_KONG|TAIPEI)|CHINA STANDARD TIME|PRC)"?$/.test(x)))item.badZone=true;
      if(key==='EXDATE'||key==='RDATE')item[key]=[item[key],v].filter(Boolean).join(',');
      else if(/^(STATUS|SUMMARY|DESCRIPTION|LOCATION|UID|DTSTART|DTEND|DUE|RECURRENCE-ID|DURATION|RRULE|COMPLETED)$/.test(key))item[key]=v;
    }
    return rows;
  }
  function recurrence(r,start,exceptions){
    const skip=new Set((r.EXDATE||'').split(',').map(stamp));
    const set=new Set([start,...(r.RDATE||'').split(',').map(stamp).filter(Number.isFinite)]);
    if(r.RRULE){
      const rule=Object.fromEntries(r.RRULE.split(';').map(s=>s.split('=')));
      if(!['WEEKLY','DAILY'].includes(rule.FREQ)||Object.keys(rule).some(k=>!['FREQ','INTERVAL','BYDAY','COUNT','UNTIL','WKST'].includes(k))||rule.WKST&&rule.WKST!=='MO')return null;
      const interval=+(rule.INTERVAL||1),count=+(rule.COUNT||1000);
      if(!(interval>=1&&count>=1))return null;
      let until=rule.UNTIL?stamp(rule.UNTIL)+(rule.UNTIL.length===8?day-1:0):start+365*day;
      if(!Number.isFinite(until))return null;
      const days=rule.BYDAY?.split(',').map(d=>['MO','TU','WE','TH','FR','SA','SU'].indexOf(d));
      if(days?.includes(-1))return null;
      let n=1;
      for(let i=1;i<=730&&start+i*day<=until&&n<count;i++){
        const t=start+i*day,wd=dow(date(t));
        if(rule.FREQ==='DAILY'?i%interval:Math.floor((dow(date(start))+i)/7)%interval)continue;
        if(days?!days.includes(wd):rule.FREQ==='WEEKLY'&&wd!==dow(date(start)))continue;
        set.add(t);n++;
      }
    }
    return [...set].filter(t=>!skip.has(t)&&!exceptions.has(r.UID+':'+t));
  }
  function parse(text){
    let rows=unpack(text),tasks=[],events=[],skipped=0;
    const exceptions=new Set(rows.filter(r=>r['RECURRENCE-ID']).map(r=>r.UID+':'+stamp(r['RECURRENCE-ID'])));
    for(const r of rows){
      if(r.STATUS==='CANCELLED')continue;
      const todo=r.kind==='VTODO',raw=todo?r.DUE||r.DTSTART:r.DTSTART,start=stamp(raw);
      const title=clean(r.SUMMARY),text=clean(r.DESCRIPTION),location=clean(r.LOCATION);
      if(!title||!Number.isFinite(start)||r.badZone){skipped++;continue}
      let span=stamp(r.DTEND)-start;
      const dur=r.DURATION?.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
      if(dur)span=(+(dur[1]||0)*86400+ +(dur[2]||0)*3600+ +(dur[3]||0)*60+ +(dur[4]||0))*1000;
      if(!todo&&!(span>0))span=raw.length===8?day:3600000;
      const times=recurrence(r,start,r['RECURRENCE-ID']?new Set():exceptions);
      if(!times){skipped++;continue}
      for(const t of times){
        if(tasks.length+events.length>=8000)throw Error('单次最多导入 8,000 条，请按学期拆分日历。');
        const id='file:'+(r.UID||title+location)+':'+(r.RRULE||r.RDATE||!r.UID||r['RECURRENCE-ID']?t:'');
        const base={id,title,source:'file',text};
        if(todo)tasks.push({...base,due:t+(raw.length===8?day-60000:0),state:r.COMPLETED||r.STATUS==='COMPLETED'?'done':'todo',course:location||'日历待办'});
        else events.push({...base,location,start:t,end:t+span,type:raw.length===8?'全天':'日历'});
      }
    }
    if(!tasks.length&&!events.length)throw Error('没有可用条目。请选择含 VEVENT 或 VTODO 的北京时间或 UTC 日历。');
    return {tasks:C.unique(tasks),events:C.unique(events),source:'file',warning:skipped?'跳过 '+skipped+' 条不支持的时间或重复规则。':''};
  }
  function encode(events,tasks){
    const str=v=>String(v||'').replace(/\\/g,'\\\\').replace(/[;,]/g,'\\$&').replace(/\r?\n|\r/g,'\\n');
    const utc=t=>new Date(t).toISOString().replace(/[-:]/g,'').slice(0,15)+'Z';
    const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//THUlink//Campus//ZH','CALSCALE:GREGORIAN'];
    for(const e of [...events,...tasks.filter(t=>t.state==='todo'&&t.due)]){
      const start=e.start??e.due,end=e.end??(start+60000);
      lines.push('BEGIN:VEVENT','UID:'+encodeURIComponent(e.id)+'@qingxu.local','DTSTAMP:'+utc(Date.now()),'SUMMARY:'+str((e.due?'截止 · ':'')+e.title));
      if(e.type==='全天')lines.push('DTSTART;VALUE=DATE:'+date(start).replaceAll('-',''),'DTEND;VALUE=DATE:'+date(end).replaceAll('-',''));
      else lines.push('DTSTART:'+utc(start),'DTEND:'+utc(end));
      if(e.location&&!(e.rooms?.length>1&&!e.chosenRoom))lines.push('LOCATION:'+str(e.location));
      if(e.rooms?.length>1)lines.push('DESCRIPTION:'+str((e.chosenRoom?'已在 THUlink 手动标记考场。':'个人考场待核对。')+'学校列出的考场有 '+e.rooms.join('、')));
      else if(e.academic&&e.text)lines.push('DESCRIPTION:'+str(e.text));
      else if(e.course)lines.push('DESCRIPTION:'+str(e.course));
      lines.push('END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    return lines.map(line=>{
      let out='',n=0;
      for(const c of line){const len=new TextEncoder().encode(c).length;if(n+len>74){out+='\r\n ';n=1}out+=c;n+=len}
      return out;
    }).join('\r\n')+'\r\n';
  }
  return {parse,encode};
})();
if(typeof module!=='undefined')module.exports=CalendarFile;
