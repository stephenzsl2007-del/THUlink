'use strict';
// Shared by the isolated reader and the user-triggered download action.
// A URL, including any temporary query parameters, never leaves the school view.
const SchoolAttachments=(()=>{
  const learn='https://learn.tsinghua.edu.cn';
  const info='https://info.tsinghua.edu.cn';
  const valid=value=>typeof value==='string'&&/^[\w.-]{1,128}$/.test(value)&&value!=='.'&&value!=='..';
  const clean=value=>String(value??'').replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,512);
  const login=()=>{throw Object.assign(Error('请重新登录学校页面。'),{requiresLogin:true})};
  const fail=()=>{throw Object.assign(Error('未能识别附件列表，请查看学校原页。'),{issue:'format'})};
  const expired=/登录超时|登录失效|登录已过期|统一身份认证|请先登录|请重新登录|未登录|会话已过期|session expired|login timeout/i;
  // Both sites sometimes send the sign-in page or a JSON error with HTTP 200.
  // Never infer login failure from a teacher's notice or homework description.
  async function response(r,raw=false){
    if(r.status===401)login();
    if(!r.ok&&r.status!==403)throw Object.assign(Error('学校返回 '+r.status+'，请稍后重试。'),{issue:'server'});
    const bytes=await r.arrayBuffer();
    let value;
    try{value=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
    catch{value=new TextDecoder('gb18030').decode(bytes)}
    const html=value.trimStart().startsWith('<');
    if(html&&expired.test(value.match(/<title\b[^>]*>([^<]*)<\/title>/i)?.[1]||''))login();
    let data;
    if(!html&&(!raw||/^\s*\{/.test(value))){
      try{data=JSON.parse(value)}catch{}
      if(String(data?.code)==='401'||(data?.result!=='success'&&
        [data?.message,data?.msg,data?.error].some(v=>typeof v==='string'&&v.length<200&&expired.test(v))))login();
    }
    if(r.status===403)throw Object.assign(Error('学校未授予访问权限。'),{issue:'permission'});
    if(raw)return value;
    if(data===undefined){
      if(html&&/<input\b[^>]*\btype\s*=\s*["']?password\b/i.test(value))login();
      fail();
    }
    return data;
  }
  function route(site,spec){
    if(!valid(spec?.id))fail();
    if(site===info&&spec.kind==='info')return '/b/info/xxfb_fg/xnzx/template/detail?xxid='+spec.id+'&preview=';
    if(site!==learn||!valid(spec.courseId))fail();
    if(spec.kind==='hw')return '/f/wlxt/kczy/zy/student/viewCj?wlkcid='+spec.courseId+'&xszyid='+spec.id;
    if(spec.kind==='gg')return '/f/wlxt/kcgg/wlkc_ggb/student/beforeViewXs?wlkcid='+spec.courseId+'&id='+spec.id;
    fail();
  }
  function portalFiles(dto){
    if(!dto||typeof dto!=='object'||Array.isArray(dto)||
        (!('fjs_template' in dto)&&typeof dto.nr!=='string'&&typeof dto.bt!=='string'))fail();
    const rows=dto.fjs_template??[];
    if(!Array.isArray(rows))fail();
    const files=new Map();
    for(const row of rows){
      const key=String(row?.wjid??'');
      if(!valid(key))continue;
      files.set(key,{key,name:clean(row.wjmc)||'通知附件 '+(files.size+1),size:'',group:'通知附件',
        href:info+'/b/info/wj/download/'+key});
    }
    // Some notices put a portal file link in the body instead of the list.
    if(typeof dto.nr==='string'&&/<a\s/i.test(dto.nr)){
      const body=document.createElement('template');
      body.innerHTML=dto.nr;
      for(const a of body.content.querySelectorAll('a[href]')){
        let address;
        try{address=new URL(a.getAttribute('href'),info)}catch{continue}
        if(address.origin!==info||address.username||address.password)continue;
        const key=address.pathname.match(/^\/b\/info\/wj\/download\/([\w.-]+)$/)?.[1];
        if(!valid(key)||files.has(key))continue;
        const name=clean(a.getAttribute('download')||a.textContent||a.title)||'通知附件 '+(files.size+1);
        files.set(key,{key,name,size:'',group:'通知附件',href:info+address.pathname});
      }
    }
    if(rows.length&&!files.size)fail();
    return [...files.values()];
  }
  function parseLink(raw,spec){
    // Only accept actual Learn file endpoints, including those nested in a viewer.
    const parse=value=>{
      if(!value||/[\u0000-\u001f\\]/.test(value)||/(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i.test(value.split('?')[0]))throw Error();
      const address=new URL(value.replaceAll('&amp;','&'),learn);
      if(address.origin!==learn||address.username||address.password)throw Error();
      return address;
    };
    try{
      const viewer=parse(raw);
      const nested=viewer.searchParams.getAll('downloadUrl');
      if(nested.length>1)return null;
      const url=nested.length?parse(nested[0]):viewer;
      // Learn's openNewWindow exposes a *nested* direct download. Validate
      // the exact path and use the final segment for both direct and preview links.
      const hw=url.pathname.match(/^\/b\/wlxt\/kczy\/zy\/student\/downloadFile\/([\w.-]+)\/([\w.-]+)$/);
      const gg=url.pathname.match(/^\/b\/wlxt\/kcgg\/wlkc_ggb\/student\/kcggFjxz\/([\w.-]+)\/([\w.-]+)\/([\w.-]+)$/);
      const parts=hw||gg;
      if(parts){
        if(!parts.slice(1).every(valid))return null;
        if(spec&&(spec.courseId!==parts[1]||spec.kind!==(hw?'hw':'gg')||(gg&&spec.id!==gg[2])))return null;
        if(nested.length&&viewer.searchParams.getAll('fileId').some(id=>id!==parts.at(-1)))return null;
        return {key:parts.at(-1),href:learn+url.pathname};
      }
      if(!/^\/[bf]\/wlxt\/(?:[\w.-]+\/)+(?:[\w-]*download[\w.-]*)(?:\/[\w.-]+)?$/i.test(url.pathname)||
         /downloadFileBefore\/?$/i.test(url.pathname))return null;
      // Ignore stale security fields. Only the current page can supply them.
      url.hash='';
      url.searchParams.delete('_csrf');
      const ids=[url,viewer].flatMap(u=>['wjid','fileId','fjid','fileid'].map(p=>u.searchParams.get(p)));
      const key=ids.find(valid)||'';
      return {key,href:url.href};
    }catch{return null}
  }
  function learnDetail(html,spec){
    // Parsing using a template keeps embedded scripts/resources inert.
    const template=document.createElement('template');
    template.innerHTML=html;
    const doc=template.content;
    if(doc.querySelector('input[type=password]')||expired.test(doc.querySelector('title')?.textContent||''))login();
    const hw=spec.kind==='hw';
    const blocks=[...doc.querySelectorAll(hw?'.fujian':'#attachment, .fujian')];
    const roles=['作业附件','参考答案','我的提交','批改附件'];
    const entries=new Map();
    let invalid=false;
    function add(anchor,block,group,inline=false){
      const link=parseLink(anchor.getAttribute('href'),spec);
      if(!link){
        if(!inline&&/(?:download|fileId=|wjid=)/i.test(anchor.getAttribute('href')||''))invalid=true;
        return;
      }
      const parent=anchor.closest('.fl')||block;
      const size=clean((parent?.querySelector('span[class*="color"], .size')||block?.querySelector('span[class*="color"], .size'))?.textContent).slice(0,40);
      const label=clean(anchor.textContent);
      const generic=s=>/^(?:下载(?:附件|文件)?|预览|附件|点击下载|download|preview)?$/i.test(s);
      const labels=[anchor.getAttribute('download'),anchor.getAttribute('title'),label,
        parent?.querySelector('.ftitle')?.textContent,hw||inline?'':spec.hint].map(clean).filter(s=>!generic(s));
      const name=labels.find(s=>/\.[a-z0-9]{1,10}$/i.test(s))||labels[0];
      const ref=link.key||link.href;
      const old=entries.get(ref);
      if(!old)entries.set(ref,{...link,name,group,size});
      else if(!old.name&&name)old.name=name;
    }
    blocks.forEach((block,index)=>{
      const group=hw?(blocks.length===4?roles[index]:'作业附件'):'公告附件';
      for(const a of block.querySelectorAll('a[href]'))add(a,block,group);
    });
    const extra='a[href*="openNewWindow?"],a[href*="/student/downloadFile/"],a[href*="/student/kcggFjxz/"]';
    for(const a of doc.querySelectorAll(hw?extra:extra+',a.ml-10[href],.ml-10 a[href]')){
      if(a.closest('.fujian,#attachment'))continue;
      add(a,a.closest('.fl'),hw?'作业附件':'公告附件');
    }
    const content=hw?'div.list.calendar .c55, .zy-content':'.ggnr,.gg-content,#ggnr,.bulletin-content,#content,.content-right';
    for(const body of doc.querySelectorAll(content)){
      for(const a of body.querySelectorAll('a[href]'))add(a,null,'正文附件',true);
    }
    if(!entries.size&&(invalid||spec.hint||(!blocks.length&&!doc.querySelector('.boxbox,'+content))))fail();
    const body=doc.querySelector(hw?'.list.calendar .c55,.zy-content':'.ggnr,.gg-content,#ggnr,.bulletin-content');
    const files=[...entries.values()].map((f,i)=>({...f,name:f.name||'附件 '+(i+1)}));
    return {files,body:body?.innerHTML};
  }
  const learnFiles=(html,spec)=>learnDetail(html,spec).files;
  function metadata(files){
    return files.map(({key,name,size,group})=>({key,name,size,group}));
  }
  async function detail(site,spec,get){
    const path=route(site,spec);
    if(site===info){
      const dto=(await get(path,false))?.object?.xxDto;
      return {files:portalFiles(dto),body:dto?.nr};
    }
    const html=await get(path,true);
    try{return learnDetail(html,spec)}
    catch(e){
      // Some open assignments expose the materials only on the submission
      // form. Read that page once (GET), never send an answer or retry a login.
      if(e.issue!=='format'||spec.kind!=='hw'||spec.state!=='todo')throw e;
      return learnDetail(await get(path.replace('/viewCj?','/tijiao?'),true),spec);
    }
  }
  const list=async(site,spec,get)=>(await detail(site,spec,get)).files;
  function selected(files,spec){
    const matches=files.filter(f=>f.key===spec.key&&f.name===spec.name&&f.group===spec.group);
    return matches.length===1?matches[0]:null;
  }
  return {route,portalFiles,parseLink,learnFiles,metadata,list,detail,response,selected};
})();
if(typeof module!=='undefined')module.exports=SchoolAttachments;
