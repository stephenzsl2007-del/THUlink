'use strict';
// Runs in WKContentWorld.defaultClient on the selected site only. No persistent
// message handler is installed on university pages. Return normalized fields only.
async function readSchool(kind,role,windows,attachment=null,learnCalendar=null) {
  const filesAPI=typeof SchoolAttachments==='undefined'?require('./attachments'):SchoolAttachments;
  const pictures=typeof SchoolImages==='undefined'?require('./images'):SchoolImages;
  const noticeList='/b/wlxt/kcgg/wlkc_ggb/student/pageListXsbyWgq';
  function readPictures(html,base){
    return pictures.read(html,base,rich,(url,options)=>{
      const u=new URL(url);
      if(u.origin!==origin)fail('图片来源不匹配。');
      if(u.pathname===pictures.inlinePath&&csrf)u.searchParams.set('_csrf',csrf);
      return fetch(u.href,options);
    });
  }
  async function noticeBody(base){
    const aoData=JSON.stringify([{name:'wlkcid',value:attachment.courseId}]);
    const r=await request(noticeList,{aoData});
    const rows=r?.object?.aaData??r?.object?.resultsList;
    const row=r?.result==='success'&&Array.isArray(rows)&&rows.find(n=>
      str(n.ggid)===attachment.id&&(!n.wlkcid||str(n.wlkcid)===attachment.courseId));
    if(!row||typeof row.ggnr!=='string')throw Object.assign(Error('未找到公告正文。'),{issue:'format'});
    const body=unpack(row.ggnr);
    return {body,hasFile:!!str(row.fjmc),parts:await readPictures(body,base)};
  }
  async function readAttachments(){
    const base=filesAPI.route(origin,attachment);
    // An illustrated announcement already tells us where the editor body
    // lives. Begin its read and image transfer alongside the file lookup.
    const illustrated=attachment.kind==='gg'&&attachment.images;
    const early=illustrated?noticeBody(base).catch(error=>({error})):null;
    let detail,problem,parts;
    try{detail=await filesAPI.detail(origin,attachment,(path,raw)=>request(path,null,raw))}
    catch(e){
      if(e.issue!=='format'||attachment.kind!=='gg')throw e;
      problem=e;
    }
    let {files=[],body}=detail||{};
    // The announcement page can be just a shell with no attachment block.
    // Its course list still has the complete encoded editor content. Select
    // the requested notice only, including on a first open after upgrading.
    if(attachment.kind==='gg'&&(!body||illustrated)){
      try{
        const original=await (early||noticeBody(base));
        if(original.error)throw original.error;
        if(original.parts||!pictures.has(body)){
          body=original.body;
          parts=original.parts;
        }
        if(!attachment.hint&&!original.hasFile)problem=null;
      }catch(e){
        if(e.requiresLogin||!detail)throw e;
      }
    }
    const text=typeof body==='string'?strip(body):'';
    if(kind==='learn'&&!parts)parts=await readPictures(body,base);
    if(problem&&!parts)throw problem;
    return {source:kind,attachments:filesAPI.metadata(files),...(text?{text}:{}),
      ...(parts?{parts,...await pictures.version(body)}:{}),...(problem?{missingFiles:true}:{})};
  }
  const host=location.hostname, origin=location.origin, path=location.pathname;
  const fail=message=>{throw new Error(message)};
  if(location.protocol!=='https:')fail('请使用学校的 HTTPS 页面。');
  const enc=encodeURIComponent;
  const str=x=>String(x??'').trim();
  const rich=typeof SchoolText==='undefined'?require('../Web/school-text'):SchoolText;
  const strip=rich.plain;
  function unpack(x){
    try{return new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(x),c=>c.charCodeAt(0)))}
    catch{return x}
  }
  const decode=x=>strip(unpack(x));
  function ms(v){
    if(!v)return null;
    if(/^\d{10,13}$/.test(v))return Number(v)*(+v<1e11?1000:1);
    const t=str(v).replace(/：/g,':').replace(/\//g,'-').replace(' ','T');
    const p=t.match(/^(\d{4})-(\d\d?)-(\d\d?)(?:T(\d\d?):(\d\d)(?::(\d\d)(?:\.\d+)?)?)?$/);
    if(p)return Date.UTC(+p[1],+p[2]-1,+p[3],+(p[4]||0)-8,+(p[5]||0),+(p[6]||0))||null;
    return Date.parse(t)||null;
  }
  const ymd=t=>t?new Date(t+28800000).toISOString().slice(0,10):null;
  let csrf='';
  async function request(route,post,raw=false){
    const u=new URL(route,origin);
    if(u.origin!==origin)fail('数据来源不匹配。');
    if(csrf)u.searchParams.set('_csrf',csrf);
    const options={mode:'same-origin',credentials:'same-origin',cache:'no-store',redirect:'error',
      headers:{'X-Requested-With':'XMLHttpRequest'},signal:AbortSignal.timeout(18000)};
    if(post){options.method='POST';options.body=new FormData();for(const [k,v] of Object.entries(post))options.body.append(k,v)}
    const r=await fetch(u.href,options);
    if(kind==='info'||kind==='learn')return filesAPI.response(r,raw);
    if(r.status===401)throw Object.assign(Error('登录已过期，请重新连接。'),{requiresLogin:true});
    if(!r.ok)fail('学校返回 '+r.status+'。请确认已登录，再试一次。');
    if(!raw)return r.json();
    const bytes=await r.arrayBuffer();
    try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
    catch{return new TextDecoder('gb18030').decode(bytes)}
  }
  async function pool(items,fn,limit=4){
    let index=0;
    await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{
      while(index<items.length)await fn(items[index++]);
    }));
  }
  function pageField(){
    const meta=document.querySelector('meta[name="_csrf"],input[name="_csrf"]');
    const field=meta?.content||meta?.value;
    if(field)return field;
    const match=document.documentElement.innerHTML.match(/[?&](?:amp;)?_csrf=([A-Za-z0-9%_.~-]+)/);
    return match?decodeURIComponent(match[1]):'';
  }
  if(kind==='learn'){
    if(host!=='learn.tsinghua.edu.cn'||!path.startsWith('/f/wlxt/'))fail('请先登录网络学堂，进入学生课程首页再读取。');
    csrf=pageField();
    if(!csrf){
      const home=await request('/f/wlxt/index/course/student/',null,true);
      const field=home.match(/[?&](?:amp;)?_csrf=([A-Za-z0-9%_.~-]+)/);
      if(field)csrf=decodeURIComponent(field[1]);
    }
    if(attachment){
      if(!csrf)throw Object.assign(Error('请先登录网络学堂。'),{requiresLogin:true});
      return readAttachments();
    }
    if(!csrf)throw Object.assign(Error('请重新登录网络学堂并进入学生课程首页。'),{requiresLogin:true});
    const semester=(await request('/b/kc/zhjw_v_code_xnxq/getCurrentAndNextSemester')).result;
    if(!semester?.id)fail('未获取到当前学期，请确认已登录学生账号。');
    const term={start:ymd(ms(semester.kssj)),end:ymd(ms(semester.jssj)),name:str(semester.xnxq||semester.id)};
    const list=await request('/b/wlxt/kc/v_wlkc_xs_xkb_kcb_extend/student/loadCourseBySemesterId/'+enc(semester.id)+'/zh');
    if(!Array.isArray(list.resultList)||list.message!=='success')fail('无法获取本学期课程，请重新登录网络学堂。');
    if(list.resultList.length===0)fail('本学期课程列表为空。保留原有数据，请核对学期和学生身份。');
    const courses=list.resultList.map(c=>({
      id:str(c.wlkcid),title:strip(c.kcm||c.zywkcm||c.ywkcm),teacher:strip(c.jsm),meetings:[],
      href:origin+'/f/wlxt/index/course/student/course?wlkcid='+enc(c.wlkcid)
    }));
    if(courses.some(c=>!c.id||!c.title))fail('课程字段发生变化，请查看网络学堂。');
    const tasks=[],notes=[],files=[],activities=[],jobs=[],errors=[],missing=[],limits=new Set(),truncated=new Set();
    // Keep the student API's list size bounded. A capped list must not erase older entries.
    async function page(route,label,id,group){
      const data=await request(route+'&size=200');
      if(data.result && data.result!=='success')throw Error();
      const items=data.object?.resultsList??data.object;
      if(!Array.isArray(items))throw Error();
      if(items.length>=200||Number(data.object?.totalCount)>items.length){
        if(group==='files')truncated.add(id);
        else {limits.add(label);missing.push([id,group])}
      }
      return items;
    }
    for(const c of courses){
      const id=enc(c.id),ao={aoData:JSON.stringify([{name:'wlkcid',value:c.id}])};
      const courseInfo={course:c.title,courseId:c.id};
      async function rows(endpoint){
        const r=await request(endpoint,ao);
        if(r.result!=='success')throw Error();
        const items=r.object?.aaData??r.object?.resultsList;
        if(!Array.isArray(items))throw Error();
        return items;
      }
      jobs.push(['上课时间',c.id,'meetings',async()=>{
        const places=await request('/b/kc/v_wlkc_xk_sjddb/detail?id='+id);
        if(!Array.isArray(places))throw Error();
        c.meetings=places.map(strip);
      }]);
      for(const [suffix,state] of [['Wj','todo'],['Yjwg','sent'],['Ypg','graded']]){
        jobs.push(['作业',c.id,state,async()=>{
          const group=(await rows('/b/wlxt/kczy/zy/student/zyList'+suffix)).map(item=>{
            if(!item.xszyid||!item.bt)throw Error();
            const link=state==='todo'?'tijiao':'viewCj';
            const score=Number(item.cj);
            return {...courseInfo,id:'hw:'+item.xszyid,title:strip(item.bt),due:ms(item.jzsj),
              submitted:ms(item.scsj),graded:ms(item.pysj),group:String(item.zywcfs)==='2',
              offline:String(item.zytjfs)==='0',score:state==='graded'&&str(item.cj)&&Number.isFinite(score)&&score>=0?score:null,
              late:ms(item.bjjzsj),state,text:strip(item.pynr),base:str(item.zyid),
              href:origin+'/f/wlxt/kczy/zy/student/'+link+'?wlkcid='+id+'&xszyid='+enc(item.xszyid)};
          });
          tasks.push(...group)
        }]);
      }
      jobs.push(['文件',c.id,'files',async()=>{
        const result=await page('/b/wlxt/kj/wlkc_kjxxb/student/kjxxbByWlkcidAndSizeForStudent?wlkcid='+id,'文件',c.id,'files');
        const folders=new Map();
        if(truncated.has(c.id)||result.some(row=>row.kjflid)){
          try{
            const cats=await request('/b/wlxt/kj/wlkc_kjflb/student/pageList?wlkcid='+id);
            for(const cat of cats.object.rows)folders.set(String(cat.kjflid),strip(cat.bt));
          }catch{} // A missing folder name must not hide otherwise usable files.
        }
        if(truncated.has(c.id)){
          // A large course can exceed the general list's 200-item limit.
          // Read its published category lists and keep all already seen metadata.
          const overflow=[],seen=new Set(result.map(r=>String(r.kjxxid||r.wjid)));
          let complete=folders.size>0 && folders.size<=16;
          for(const category of [...folders.keys()].slice(0,16)){
            if(!/^[a-zA-Z0-9_-]+$/.test(category)){complete=false;continue}
            try{
              const result=await request('/b/wlxt/kj/wlkc_kjxxb/student/kjxxb/'+id+'/'+enc(category));
              if(result.result!=='success'||!Array.isArray(result.object))throw Error();
              for(const row of result.object){
                if(!Array.isArray(row)||!row[1]||!row[7])throw Error();
                const key=String(row[0]||row[7]);
                if(seen.has(key))continue;
                seen.add(key);
                const record={kjxxid:key,bt:row[1],sfqd:row[2],ms:row[5],scsj:row[6],wjid:row[7],
                  wjdx:row[9],wjlx:row[13],kjflid:category};
                overflow.push(record);
              }
            }catch{complete=false;break}
          }
          result.push(...overflow);
          if(!complete||!overflow.length){limits.add('文件');missing.push([c.id,'files'])}
        }
        files.push(...result.map(row=>{
          if(!row.wjid||!row.bt)throw Error();
          return {...courseInfo,id:'file:'+id+':'+str(row.kjxxid||row.wjid),fileId:str(row.wjid),
            title:strip(row.bt),text:strip(row.ms).slice(0,4096),time:ms(row.scsj),size:Math.max(0,Number(row.wjdx)||0),
            ext:str(row.wjlx).slice(0,20),folder:folders.get(String(row.kjflid))||'',
            important:['1','是','true'].includes(str(row.sfqd))};
        }));
      }]);
      for(const [endpoint,label,kind] of [['kctlList','讨论','discussion'],['kcdyList','答疑','question']]){
        jobs.push([label,c.id,kind,async()=>{
          const items=await page('/b/wlxt/bbs/bbs_tltb/student/'+endpoint+'?wlkcid='+id,label,c.id,kind);
          activities.push(...items.map(row=>{
            if(!row.id||!row.bt)throw Error();
            const route=kind==='question'?'bbs_kcdy/student/viewDyById':'bbs_tltb/student/viewTlById';
            const query='?wlkcid='+id+'&id='+enc(row.id)+(kind==='question'?'':'&tabbh=1&bqid='+enc(row.bqid||''));
            return {...courseInfo,id:kind+':'+id+':'+str(row.id),title:strip(row.bt),kind,
              author:strip(row.fbrxm),time:ms(row.zhhfsj)||ms(row.fbsj),published:ms(row.fbsj),
              replies:Math.max(0,Number(row.hfcs)||0),text:kind==='question'?decode(row.wtnr||'').slice(0,4096):'',
              href:origin+'/f/wlxt/bbs/'+route+query};
          }));
        }]);
      }
      jobs.push(['问卷',c.id,'survey',async()=>{
        const items=await rows('/b/wlxt/kcwj/wlkc_wjb/student/pageListWks');
        activities.push(...items.map(row=>{
          if(!row.wjid||!row.wjbt)throw Error();
          const subtype=({'投票':'tp','填表':'tb','tp':'tp','tb':'tb'})[row.wjlx]||'wj';
          return {...courseInfo,id:'survey:'+id+':'+str(row.wjid),title:strip(row.wjbt),kind:'survey',
            label:subtype==='tp'?'投票':subtype==='tb'?'填表':'问卷',author:strip(row.scrxm),
            time:ms(row.kssj)||ms(row.scsj),due:ms(row.jssj),submitted:ms(row.tjsj),
            href:origin+'/f/wlxt/kcwj/wlkc_wjb/student/beforeAdd?wlkcid='+id+'&wjid='+enc(row.wjid)+'&wjlx='+subtype+'&jswj=no'};
        }));
      }]);
      jobs.push(['公告',c.id,'notes',async()=>{
        const group=await Promise.all((await rows(noticeList)).map(async n=>{
          if(!n.ggid||!n.bt)throw Error();
          const body=unpack(n.ggnr||'');
          return {...courseInfo,id:'gg:'+n.ggid,title:strip(n.bt),text:strip(body),...await pictures.version(body),time:ms(n.fbsjStr||n.fbsj),
            author:strip(n.fbrxm),attachmentName:strip(n.fjmc||'').slice(0,512),read:['是','1',1,true].includes(n.sfyd),kind:'课程公告',
            href:origin+'/f/wlxt/kcgg/wlkc_ggb/student/beforeViewXs?wlkcid='+id+'&id='+enc(n.ggid)};
        }));
        notes.push(...group);
      }]);
    }
    let loginError;
    await pool(jobs,async([label,id,key,run])=>{
      if(loginError)return;
      try{await run()}catch(e){
        if(e.requiresLogin)loginError=e;
        else {errors.push(label);missing.push([id,key])}
      }
    });
    if(loginError)throw loginError;
    if(errors.length===jobs.length)fail('课程详情读取失败，已保留原数据。请重新登录后重试。');
    // Only request descriptions for the closest open assignments. Other items link to the course site.
    for(const t of tasks)if(t.state==='todo'&&!t.text)t.bodyUnavailable=true;
    await pool(tasks.filter(t=>t.state==='todo'&&t.base&&(!t.due||t.due>Date.now())).sort((a,b)=>a.due-b.due).slice(0,20),async t=>{
      try{
        const detail=await request('/b/wlxt/kczy/zy/student/detail',{id:t.base});
        if(detail.result==='success'&&typeof detail.msg==='string'){
          t.text=strip(detail.msg);
          Object.assign(t,await pictures.version(detail.msg));
          delete t.bodyUnavailable;
        }
      }catch(e){if(e.requiresLogin)loginError=e}
    },3);
    if(loginError)throw loginError;
    for(const t of tasks)delete t.base;
    // If a submission moves between lists during one sync, prefer server progress.
    const rank={todo:0,sent:1,graded:2};
    tasks.sort((a,b)=>rank[a.state]-rank[b.state]);
    const latest=Array.from(new Map(tasks.map(t=>[t.id,t])).values());
    let warning=errors.length?'有 '+errors.length+' 组'+[...new Set(errors)].join('、')+'未读到。同学期缺失项沿用已有缓存，列表可能不完整，请重试或核对官网。':'';
    if(limits.size)warning+='部分课程的'+[...limits].join('、')+'达到单次读取上限。完整记录请查看学堂。';
    // Use only the signed-in student's profile link, never names from course content.
    const studentName=rich.studentName(document.querySelector('a.user-log')?.textContent);
    return {source:'learn',schoolTextVersion:rich.version,studentName,term,courses,tasks:latest,notes,files,activities,warning,missing};
  }
  if(kind==='rooms'){
    if(host!=='cab.lib.tsinghua.edu.cn'||path!=='/')fail('请先打开图书馆研读间系统。');
    const requireLogin=()=>{throw Object.assign(Error('请先完成学校统一认证。'),{requiresLogin:true})};
    async function roomData(route){
      const res=await request('/ic-web/'+route);
      if(res?.code===401||res?.code===403||/未登录|未登陆|登录失效|登录超时|请.*登[录陆]|未认证|未授权/i.test(res?.message||''))requireLogin();
      if(res?.code!==0)fail('无法读取研读间记录，原有数据已保留。');
      return res.data;
    }
    const me=await roomData('auth/userInfo');
    if(!/^[1-9]\d{0,12}$/.test(String(me?.accNo)))requireLogin();
    const now=Date.now(),from=ymd(now),to=ymd(now+6*86400000);
    const rows=await roomData('reserve/resvInfo?needStatus=8454&orderKey=gmt_create&orderModel=desc&beginDate='+from+'&endDate='+to);
    if(!Array.isArray(rows)||rows.length>500)fail('未读到完整的研读间记录，原有数据已保留。');
    const bookings=rows.map(r=>{
      const start=ms(r?.resvBeginTime),end=ms(r?.resvEndTime);
      const location=strip(r?.resvDevInfoList?.[0]?.devName).slice(0,120);
      if(!location||!start||!end||end<=start||ymd(start)<from||ymd(start)>to)fail('研读间记录格式已变更，原有数据已保留。');
      return {id:'room:'+start+':'+end+':'+location,start,end,location,status:'已预约'};
    });
    return {source:'rooms',bookings,warning:''};
  }
  if(kind==='seats'){
    if(host!=='seat.lib.tsinghua.edu.cn'||!/^\/user\/index\/book(?:\/|$)/.test(path))
      throw Object.assign(Error('请先登录图书馆座位系统，打开「我的预约」。'),{requiresLogin:true});
    // Read the visible record table only. No cancellation URL or action field leaves the page.
    const fields=typeof seatRecordCells==='function'?seatRecordCells:require('./seat-row');
    const tables=[...document.querySelectorAll('table')];
    const table=tables.find(t=>/预约空间|预约编号|预约号|座位|预约地点/.test(t.querySelector('thead')?.innerText||t.rows?.[0]?.innerText||''))
      ||tables.find(t=>[...t.querySelectorAll('tbody tr')].some(r=>fields(r,t)));
    if(!table&&/请先登录|统一认证/.test(document.body.innerText))throw Object.assign(Error('请登录座位系统。'),{requiresLogin:true});
    if(!table)fail('没有找到预约记录表。请在「我的预约」中查看，原有记录已保留。');
    const rows=[...table.querySelectorAll('tr')].filter(r=>r.cells?.length>=5&&!r.querySelector('th')&&!/开始时间/.test(r.innerText||''));
    const bookings=rows.map(row=>{
      const parsed=fields(row,table);
      if(!parsed)fail('预约记录格式有变化，未更新本地记录。');
      const {order,location,status}=parsed,start=ms(parsed.start),end=ms(parsed.end);
      if(!start)fail('预约记录格式有变化，未更新本地记录。');
      return {id:'seat:'+order,location,start,status,...(end>start?{end}:{})};
    });
    if(!bookings.length&&!/暂无|无记录|没有.*记录|0\s*条|No (?:record|data)/i.test(document.body.innerText))
      fail('未读到有效预约记录，之前的数据已保留。');
    return {source:'seats',bookings,warning:''};
  }
  if(kind==='spaces'){
    if(host!=='seat.lib.tsinghua.edu.cn'||!path.startsWith('/home/web/')||!/^\d{1,8}$/.test(role))fail('请先选图书馆和分区。');
    const next=windows[0]?.[0]==='tomorrow';
    const date=ymd(Date.now()+(next?86400000:0));
    const result={source:'spaces',section:role,date,time:Date.now(),spots:[]};
    const segments=(await request('/api.php/areadays/'+role))?.data?.list;
    if(!Array.isArray(segments))fail('未读取到开放日期。');
    const hours=segments.find(d=>d.day===date);
    if(!hours||!/^\d+$/.test(hours.id))return {...result,closed:true};
    const start=str(hours.startTime?.date).slice(11,16),end=str(hours.endTime?.date).slice(11,16);
    if(![start,end].every(t=>/^\d\d:\d\d$/.test(t)))fail('开放时段格式有变化。');
    const now=new Date(Date.now()+28800000).toISOString().slice(11,16);
    const from=!next&&now>start?now:start;
    if(from>=end)return {...result,closed:true};
    const params=new URLSearchParams({area:role,segment:hours.id,day:date,startTime:from,endTime:end});
    const list=(await request('/api.php/spaces_old?'+params.toString()))?.data?.list;
    if(!Array.isArray(list))fail('座位号暂时不可用。');
    // Expose just the names of seats currently marked available, never
    // information on the occupants of other seats.
    const spots=[...new Set(list.filter(n=>+n.status===1&&n.name).map(n=>strip(n.name).slice(0,48)))];
    spots.sort((a,b)=>a.localeCompare(b,'zh-CN',{numeric:true}));
    const choices=list.filter(n=>+n.status===1&&n.name&&/^\d{1,12}$/.test(n.id))
      .map(n=>({name:strip(n.name).slice(0,48),id:String(n.id)}));
    return {...result,from,end,spots,choices,segment:String(hours.id)};
  }
  if(kind==='capacity'){
    if(host!=='seat.lib.tsinghua.edu.cn'||!path.startsWith('/home/web/'))fail('请打开图书馆座位首页。');
    const labels=[['35','北馆'],['64','西馆'],['89','文科图书馆'],['6','法律图书馆'],['19','美术图书馆'],['29','金融图书馆']];
    const visible=document.body.innerText.replace(/[\s\u200b]/g,'');
    const counts=[];
    for(const [id,name] of labels){
      const match=visible.match(new RegExp(name+'(?:[(（][^()（）]{1,20}[)）])?今日剩余[：:]?(\\d+)[,，]总量[：:]?(\\d+)'));
      if(match&&+match[1]<=+match[2])counts.push({id,free:+match[1],total:+match[2]});
    }
    if(!counts.length)fail('暂时无法读取各馆余量。');
    const result={source:'capacity',time:Date.now(),counts};
    if(!role || !labels.some(([id])=>id===role))return result;
    const date=ymd(Date.now()+(windows[0]?.[0]==='tomorrow'?86400000:0));
    const sections=[];
    const base='/api.php/areas/';
    const getAreas=async suffix=>{
      const data=await request(base+suffix);
      const list=data?.data?.list?.childArea;
      if(!Array.isArray(list))throw Error();
      return list.filter(f=>+f.isValid===1&&/^\d+$/.test(f.id));
    };
    let floors;
    try{floors=await getAreas(role)}catch{return {...result,branch:role,date,sections:[],partial:true}}
    let partial=false;
    const choices=floors.map(f=>({id:str(f.id),name:strip(f.name)}));
    const selected=str(windows[0]?.[1]);
    if(!selected)return {...result,branch:role,date,floors:choices,sections};
    const chosen=floors.find(f=>str(f.id)===selected);
    if(!chosen)fail('该楼层当前不可选。');
    await pool([chosen],async f=>{
      try{
        const areas=await getAreas(f.id+'/date/'+date);
        for(const a of areas){
          const total=Number(a.TotalCount),free=total-Number(a.UnavailableSpace);
          if(!Number.isInteger(total)||total<=0||!Number.isInteger(free)||free<0||free>total)continue;
          sections.push({floor:strip(f.name),name:strip(a.name),id:str(a.id),total,free,order:+f.id});
        }
      }catch{partial=true}
    },2);
    sections.sort((a,b)=>a.order-b.order||+a.id-+b.id);
    return {...result,branch:role,date,sections,partial,floors:choices,floor:selected};
  }
  if(kind==='info'){
    if(host!=='info.tsinghua.edu.cn'||!path.startsWith('/f/info/'))fail('请先登录信息门户并打开个人首页。');
    csrf=pageField();
    if(!csrf){
      // Standard same-origin XSRF header value; never sent to the native app.
      const field=document.cookie.split(';').map(x=>x.trim()).find(x=>x.startsWith('XSRF-TOKEN='));
      if(field)csrf=decodeURIComponent(field.slice(11));
    }
    if(attachment)return readAttachments();
    const data=await request('/b/info/xxfb_fg/xnzx/template/more?oType=xs&lydw=&lmid=all&currentPage=1&length=60');
    const rows=data.object?.dataList;
    if(!Array.isArray(rows)||!rows.length)fail('未读取到校园通知，请确认可访问清华信息门户的校内资讯。');
    const channels={LM_BGTG:'办公通知',LM_ZYGG:'重要公告',LM_JWGG:'教务通知',LM_KYTZ:'科研通知',LM_HB:'海报',
      LM_XJ_XTWBGTZ:'校团委通知',LM_XSBGGG:'学生工作',LM_TTGGG:'图书馆',LM_JYGG:'学生社区',LM_XJ_XSSQDT:'社区动态',
      LM_BYJYXX:'就业通知',LM_JYZPXX:'招聘信息',LM_XJ_GJZZSXRZ:'国际组织实习'};
    const notes=rows.filter(n=>n.bt&&n.xxid).map(n=>{
      let href=origin+'/f/info/gxfw_fg/common/index';
      try{
        const url=new URL(n.url,origin);
        if(n.url&&url.origin===origin&&url.pathname.startsWith('/f/info/')&&!/ticket|csrf|token/i.test(url.search))href=url.href;
      }catch{}
      return {id:'info:'+n.xxid,channel:channels[n.lmid]||'',title:strip(n.bt),course:strip(n.dwmc_show)||'清华信息门户',time:ms(n.time),kind:'校园事务',text:'',bodyUnavailable:true,href};
    });
    if(!notes.length)fail('门户公告格式已变化。');
    await pool(notes.slice(0,12),async n=>{
      try{
        const r=await request('/b/info/xxfb_fg/xnzx/template/detail?xxid='+enc(n.id.slice(5))+'&preview=');
        if(typeof r.object?.xxDto?.nr==='string'){
          n.text=strip(r.object.xxDto.nr);
          delete n.bodyUnavailable;
        }
        n.attachments=filesAPI.metadata(filesAPI.portalFiles(r.object?.xxDto));
        n.attachmentsAt=Date.now();
        n.detailVersion=2;
      }catch(e){if(e.requiresLogin)throw e}
    },2);
    const result={source:'info',schoolTextVersion:rich.version,notes,warning:''};
    try{
      const dates=(await request('/b/info/gxfw_fg/common/deadline/list')).object;
      if(!Array.isArray(dates))throw Error();
      result.deadlines=dates.map(row=>{
        const start=ms(row.djskssj),end=ms(row.djsjzsj),title=strip(row.djsbt);
        if(!title||!end)throw Error();
        // Deadline links may include temporary parameters. Always enter through INFO.
        return {title,start,end,id:'infoDate:'+end+':'+title};
      }).sort((a,b)=>a.end-b.end);
    }catch{result.datesUnavailable=true}
    return result;
  }
  // An all-day academic notice is not a lesson and cannot certify that
  // other events in its month were loaded. Dates are Beijing, end exclusive.
  function academicNote(date,title,kind,end,allDay){
    if(!title||!/^\d{4}-\d\d-\d\d$/.test(date))return null;
    const start=ms(date);
    if(!start||ymd(start)!==date)return null;
    const label=kind+' '+title;
    const academic=/停课|停上|停开|课程暂停|取消上课/.test(label)?'停课':
      /调课|补课|改上|改为上|照常上课/.test(label)?'调课':
      /放假|假期|寒假|暑假|休假|节假日/.test(label)?'放假':
      /元旦|春节|清明节|劳动节|端午节|中秋节|国庆节/.test(label)?'节日':
      /校历|开学|注册日|考试周|考试阶段|考试期间|教学周|冬季学期|春季学期|夏季学期|秋季学期/.test(label)?'校历':'';
    if(!academic||!allDay&&!/校历|节假日/.test(kind))return null;
    const days=end?Math.ceil((end-start)/86400000):1;
    const until=start+86400000*(days>0&&days<=100?days:1);
    return {id:'academic:'+date+':'+title,title,start,end:until,type:'全天',academic};
  }
  if(kind==='registrar'&&host==='learn.tsinghua.edu.cn'){
    if(!/^\/f\/wlxt\/calendar\/student\/view\/?$/.test(path)||!['bks','yjs'].includes(role))
      fail('请先进入网络学堂学生教学日历。');
    if(typeof learnCalendar!=='string'||learnCalendar.length>4000000)
      fail('未能读取学堂月历。请等待页面加载后重试，或切换至教务系统。');
    let pages;
    try{pages=JSON.parse(learnCalendar)}catch{}
    if(!Array.isArray(pages)||pages.length>9)fail('学堂月历格式已变更，原有课表已保留。');
    const all=new Map(),ranges=[],seen=new Set(),emptyBreaks=[];
    const calendar=typeof Academic==='undefined'?require('../Web/academic'):Academic;
    let partial=false;
    for(const part of pages){
      if(!part||!Array.isArray(part.rows)||part.rows.length>2500||
        !/^\d{4}-\d\d$/.test(part.key)||seen.has(part.key))continue;
      seen.add(part.key);
      const local=new Map(),month=part.key;
      if(!part.rows.length){
        // A successfully opened month with two empty snapshots is different
        // from a timeout. Only classify it when the entire requested slice
        // is covered by the school's published vacation for the chosen role.
        if(part.confirmedEmpty===true){
          const last=ymd(Date.UTC(+month.slice(0,4),+month.slice(5),0));
          for(const [a,b] of windows){
            const from=a>month+'-01'?a:month+'-01',to=b<last?b:last;
            if(from<=to&&calendar.duringBreak(role,from,to))emptyBreaks.push([from,to]);
          }
        }
        continue;
      }
      let invalid=false;
      for(const row of part.rows){
        if(!row||typeof row.start!=='string'||!row.start.startsWith(month+'-'))continue;
        const date=row.start.slice(0,10);
        if(!windows.some(([a,b])=>a<=date&&date<=b))continue;
        const start=ms(row.start),end=typeof row.end==='string'&&ms(row.end);
        const title=typeof row.title==='string'?strip(row.title).slice(0,200):'';
        const location=typeof row.location==='string'?strip(row.location).slice(0,200):'';
        const color=typeof row.color==='string'?row.color.toLowerCase():'';
        const kindText=typeof row.type==='string'?strip(row.type):'';
        const midnight=start&&start===ms(date);
        const note=academicNote(date,title,kindText,end,row.allDay||midnight||!end);
        if(note){all.set(note.id,note);continue}
        if(row.allDay)continue;
        if(!start||!end||ymd(start)!==date||!title||end<=start||end-start>16*3600000){invalid=true;continue}
        const type=/考试|考查|期末考|期中考|exam/i.test(kindText+' '+title)||/^#c[0-9a-f]ff[ab][0-9a-f]$/.test(color)?'考试':
          /停课|停上/.test(kindText+' '+title)?'停课':/调课|补课/.test(kindText+' '+title)||/^#a[0-9a-f]f[0-9a-f]ff$/.test(color)?'调课':'课表';
        const id='reg:'+start+':'+title+':'+location;
        local.set(id,{id,title,location,start,end,type});
      }
      // A month containing only holidays may be missing the course feed.
      if(!local.size)continue;
      for(const [k,e] of local)all.set(k,e);
      // Never erase other days of a month if a timed entry was incomplete.
      if(invalid){
        partial=true;
        // Upsert confirmed items only. A malformed row may be for the
        // same date as another lesson, so do not clear that date either.
      }else{
        const last=ymd(Date.UTC(+month.slice(0,4),+month.slice(5),0));
        for(const [a,b] of windows){
          const from=a>month+'-01'?a:month+'-01',to=b<last?b:last;
          if(from<=to)ranges.push([from,to]);
        }
      }
    }
    if(!all.size)fail('所选日期内未读到有效的学堂安排。旧课表已保留，请检查日期或改用教务系统。');
    const events=[...all.values()].sort((a,b)=>a.start-b.start);
    const coverage=ranges.concat(emptyBreaks);
    const missing=windows.some(([a,b])=>!calendar.inRange(a,coverage)||!calendar.inRange(b,coverage));
    const warning=missing||partial?'部分月份未读到完整的课程安排，保留旧记录，不补入推算课程。':'';
    return {source:'registrar',schoolTextVersion:rich.version,events,ranges,emptyBreaks,role,learnCalendar:true,warning};
  }
  if(kind==='registrar'){
    const vpn=host==='webvpn.tsinghua.edu.cn',prefix=path.match(/^\/(?:https?)\/[a-f0-9]{32,}(?=\/)/)?.[0]||'';
    if(!(host==='zhjw.cic.tsinghua.edu.cn'||vpn&&prefix&&/\/jxmh[^/]*\.do/.test(path)))fail('请从信息门户进入「教学日历」，待日历显示后再读取。校外可选 WebVPN。');
    if(!['bks','yjs'].includes(role))fail('请先选择身份。');
    const ranges=[],events=[];
    for(const [a,b] of windows){
      try{
        const raw=await request((vpn?prefix:'')+'/jxmh_out.do?m='+role+'_jxrl_all&p_start_date='+a.replaceAll('-','')+'&p_end_date='+b.replaceAll('-','')+'&jsoncallback=m',null,true);
        const m=raw.trim().match(/^(?:m\s*\(\s*)?(\[[\s\S]*\])(?:\s*\))?\s*;?$/);
        if(!m)throw Error();
        const list=JSON.parse(m[1]);
        const slice=list.map(i=>{
          const d=str(i.nq).replace(/^(\d{4})(\d\d)(\d\d)$/,'$1-$2-$3');
          const start=ms(d+' '+i.kssj),end=ms(d+' '+i.jssj);
          const title=strip(i.nr),type=strip(i.fl)||'课程';
          if(d<a||d>b||!title)throw Error();
          const note=academicNote(d,title,type,end,!i.kssj||!i.jssj||start===ms(d));
          if(note)return note;
          if(!start||!end||end<=start||ymd(start)!==d)throw Error();
          return {title,location:strip(i.dd),start,end,type};
        });
        events.push(...slice);ranges.push([a,b]);
      }catch{if(!ranges.length)break}
    }
    if(!ranges.length||!events.length)fail('未读到有效课表，原有安排已保留。请检查本科生／研究生身份、日期和教务日历登录状态。');
    const blocks=[];
    for(const e of events.sort((a,b)=>a.start-b.start)){
      const last=blocks.at(-1);
      if(last&&!e.academic&&!/个人日历|考试|考查|测验|补考|期末考|期中考|exam/i.test(e.type+' '+e.title)&&last.title===e.title&&last.location===e.location&&last.type===e.type&&e.start>=last.end&&e.start-last.end<=900000)last.end=e.end;
      else blocks.push({...e,id:e.id||'reg:'+e.start+':'+e.title+':'+e.location});
    }
    return {source:'registrar',schoolTextVersion:rich.version,events:blocks,ranges,role,warning:ranges.length===windows.length?'':'只读到部分日期，缺失日期保留原安排。'};
  }
  fail('未知数据源。');
}
if(typeof module!=='undefined')module.exports=readSchool;
