'use strict';
// Invoked in the isolated world of a university page after a direct
// user action. Background synchronisation never loads this script.
async function schoolAction(operation,item) {
  const learn='https://learn.tsinghua.edu.cn';
  const info='https://info.tsinghua.edu.cn';
  const page=new URL(location.href);
  const onInfo=operation==='service'||(operation==='attachment'&&item.kind==='info');
  if(page.origin!==(onInfo?info:learn))return 'wrongPage';
  if(operation==='service'&&item.service==='registration'){
    if(!page.pathname.startsWith('/f/info/'))return 'wrongPage';
    // Follow an unambiguous navigation link only. Never activate a control
    // on a course form, infer an action URL or carry a login URL to the UI.
    const links=new Set();
    for(const a of document.querySelectorAll('a[href]')){
      const name=(a.innerText||a.title||'').trim();
      if(!/^(选课系统|进入选课|Course Registration)$/i.test(name))continue;
      try{
        const dest=new URL(a.getAttribute('href'),page);
        if(dest.protocol==='https:'&&!dest.port&&!dest.username&&!dest.password&&
          dest.hostname.endsWith('.tsinghua.edu.cn')&&dest.href!==page.href&&
          (dest.pathname.endsWith('/xklogin.do')||dest.origin===info&&dest.pathname.startsWith('/f/info/')))
          links.add(dest.href);
      }catch{}
    }
    if(links.size!==1)return 'unavailable';
    location.assign([...links][0]);
    return 'opening';
  }
  const field=document.querySelector('meta[name="_csrf"],input[name="_csrf"]');
  const m=document.documentElement.innerHTML.match(/[?&](?:amp;)?_csrf=([A-Za-z0-9%_.~-]+)/);
  let csrf=field?.content||field?.value||(m?decodeURIComponent(m[1]):'');
  if(!csrf&&page.origin===info){
    const value=document.cookie.split(';').map(s=>s.trim()).find(s=>s.startsWith('XSRF-TOKEN='));
    if(value)csrf=decodeURIComponent(value.slice(11));
  }
  if(!csrf||document.querySelector('input[type="password"]')?.type==='password')return 'login';
  const url=(route,params={})=>{
    const address=new URL(route,page.origin);
    for(const [key,value] of Object.entries(params))address.searchParams.set(key,value);
    address.searchParams.set('_csrf',csrf);
    return address.href;
  };
  const fetchPage=(href,body,timeout=20000)=>fetch(href,{
    method:body?'POST':'GET',body,mode:'same-origin',credentials:'same-origin',redirect:'error',
    signal:AbortSignal.timeout(timeout),cache:'no-store',headers:{'X-Requested-With':'XMLHttpRequest'}
  });
  if(operation==='attachment'){
    if(!page.pathname.startsWith(onInfo?'/f/info/':'/f/wlxt/'))return 'wrongPage';
    const api=typeof SchoolAttachments==='undefined'?require('./attachments'):SchoolAttachments;
    try{
      const files=await api.list(page.origin,item,async(path,raw)=>{
        return api.response(await fetchPage(url(path)),raw);
      });
      const file=api.selected(files,item);
      if(!file)return 'changed';
      const a=document.createElement('a');
      a.href=url(file.href);
      a.download=file.name;
      a.style.display='none';
      document.body.append(a);
      a.click();
      a.remove();
      return 'opening';
    }catch(e){return e.requiresLogin?'login':'unavailable'}
  }
  if(operation==='service'){
    if(!page.pathname.startsWith('/f/info/')||!/^[0-9A-F]{32}$/.test(item.service))return 'wrongPage';
    const r=await fetchPage(url('/b/yyfw/vyyfwxx/info/portal_fg/common/onlineAppRedirect',{yyfwid:item.service,machine:'p'}));
    if(r.status===401)return 'login';
    if(!r.ok)return 'unavailable';
    const href=(await r.json()).object?.roamingurl;
    if(!href||typeof href!=='string')return 'missingRoute';
    const destination=new URL(href.replaceAll('&amp;','&'),info);
    // Some older directory entries advertise HTTP. Navigate only on the
    // original known host over TLS. No cleartext request or downgrade.
    if(destination.protocol==='http:'&&!destination.port&&
      ['zhjw.cic.tsinghua.edu.cn','jxpg.cic.tsinghua.edu.cn','jxpg.tsinghua.edu.cn',
       'zhjw.tsinghua.edu.cn','academic.tsinghua.edu.cn'].includes(destination.hostname)){
      destination.protocol='https:';
    }
    if(destination.protocol!=='https:'||destination.port||destination.username||destination.password||
       !destination.hostname.endsWith('.tsinghua.edu.cn'))return 'unavailable';
    // Login redirects stay entirely inside this official view.
    location.assign(destination.href);
    return 'opening';
  }
  if(!page.pathname.startsWith('/f/wlxt/'))return 'wrongPage';
  const valid=s=>typeof s==='string'&&/^[\w.-]{1,128}$/.test(s);
  if(operation==='file'){
    if(!valid(item.fileId))return 'wrongPage';
    const route='/b/wlxt/kj/wlkc_kjxxb/student/downloadFile';
    const response=await fetchPage(url(route+'Before',{wjid:item.fileId}));
    if(!response.ok)return 'unavailable';
    const content=(await response.text()).trim();
    if(/^<(?:!doctype|html|head|body|form)/i.test(content))return 'login';
    if(content.startsWith('{')){
      const check=JSON.parse(content);
      if(check?.result==='error'||check?.result==='fail'||check?.success===false)return 'unavailable';
    }else if(/^(?:fail|error|false|denied)$/i.test(content))return 'unavailable';
    const link=document.createElement('a');
    link.href=url(route,{sfgk:'0',wjid:item.fileId});
    link.download='';
    link.style.display='none';
    document.body.append(link);
    link.click();
    link.remove();
    return 'opening';
  }
  if(operation!=='submit'||item.reviewed!==true||!valid(item.assignment)||!valid(item.courseId))return 'wrongPage';
  const correct=()=>{
    const current=new URL(location.href);
    return current.origin===learn&&current.pathname==='/f/wlxt/kczy/zy/student/tijiao'&&
      current.searchParams.get('wlkcid')===item.courseId&&current.searchParams.get('xszyid')===item.assignment;
  };
  if(!correct())return 'wrongPage';
  if(typeof item.answer!=='string'||item.answer.length>40000||(!item.answer.trim()&&!item.file))return 'empty';
  // Recheck this student's live list immediately before the only write. Never
  // overwrite an existing submission, submit for a group, or guess eligibility.
  const args=new FormData();
  args.append('aoData',JSON.stringify([{name:'wlkcid',value:item.courseId}]));
  const root='/b/wlxt/kczy/zy/student/';
  const response=await fetchPage(url(root+'zyListWj'),args);
  if(!response.ok)return 'unavailable';
  const live=await response.json();
  const rows=live.object?.aaData??live.object?.resultsList;
  if(live.result!=='success'||!Array.isArray(rows))return 'unavailable';
  const matches=rows.filter(v=>String(v.xszyid)===item.assignment);
  if(matches.length!==1)return 'changed';
  const row=matches[0];
  if((row.wlkcid!=null&&String(row.wlkcid)!==item.courseId)||Number(row.zywcfs)!==1||
    Number(row.zytjfs)!==2||row.scsj||row.sftj==='是'||row.fjid)return 'official';
  const rich=typeof SchoolText==='undefined'?require('../Web/school-text'):SchoolText;
  const title=rich.plain(row.bt);
  if(!item.title||title.replace(/\s+/g,' ')!==item.title.trim().replace(/\s+/g,' '))return 'changed';
  function date(value) {
    if(/^\d{10,13}$/.test(value))return Number(value)*(Number(value)<1e11?1000:1);
    const s=String(value??'').trim().replaceAll('/','-').replace(' ','T');
    return Date.parse(s+(/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(s)?'+08:00':''));
  }
  if(!(date(row.jzsj)>Date.now())||(row.kssj&&!(date(row.kssj)<=Date.now())))return 'official';
  const content=new FormData();
  const html=item.answer.trim()?item.answer.split(/\r\n?|\n/).map(line=>{
    const escaped=line.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
    return '<p>'+(line.trim()?escaped:'&nbsp;')+'</p>';
  }).join(''):'';
  content.append('xszyid',item.assignment);
  content.append('zynr',html);
  if(item.file){
    if(!item.name||/[\u0000-\u001f\\/]/.test(item.name)||item.file.length>28000000)return 'file';
    const raw=atob(item.file);
    if(!raw.length||raw.length!==item.size||raw.length>20*1024*1024)return 'file';
    const bytes=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
    content.append('fileupload',new Blob([bytes],{type:'application/octet-stream'}),item.name);
  }else content.append('fileupload','undefined');
  content.append('isDeleted','0');
  if(!correct())return 'wrongPage';
  try{
    const posted=await fetchPage(url(root+'tjzy'),content,120000);
    if(!posted.ok)return 'unknown';
    const status=await posted.json();
    if(status.result==='success')return 'sent';
    return status.result==='error'||status.result==='fail'?'rejected':'unknown';
  }catch{return 'unknown'} // Never replay a submission on timeout or a login redirect.
}
if(typeof module!=='undefined')module.exports=schoolAction;
