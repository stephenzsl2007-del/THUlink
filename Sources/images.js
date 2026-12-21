'use strict';
// Read only the selected Learn record, in the same isolated school view as
// the attachments. No school markup or resource URLs go to the dashboard.
const SchoolImages=(()=>{
  const origin='https://learn.tsinghua.edu.cn';
  const inlinePath='/b/wlxt/common/downloadFiles';
  const limit=8*1024*1024,total=12*1024*1024;
  const type=/^image\/(?:png|jpe?g|gif|webp)$/i;
  const fail=issue=>{throw Object.assign(Error('正文图片暂不可用。'),{issue})};
  const has=html=>typeof html==='string'&&/(?:<|&(?:amp;){0,3}(?:lt|#60|#x3c);)img[\s/>]/i.test(html);
  // A teacher can swap an image without changing the visible text. Retain
  // only a change indicator, not the editor HTML or its temporary URLs.
  async function version(html){
    if(!has(html))return {hasImages:false};
    try{
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(html));
      return {hasImages:true,imageRevision:Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')};
    }catch{
      // Versioning is optional. Never lose a notice if the API is unavailable.
      return {hasImages:true};
    }
  }
  function address(raw,base){
    if(!raw||raw.length>4096||/[\0-\x1f\\]/.test(raw))return null;
    try{
      const detail=new URL(base,origin);
      const u=new URL(raw,detail);
      if(u.origin!==origin||u.username||u.password)return null;
      // Learn's editor stores an extensionless file reference. It must
      // identify exactly one file belonging to this detail's course.
      if(u.pathname===inlinePath){
        const p=u.searchParams,course=detail.searchParams.get('wlkcid'),id=p.get('wjid');
        if(!course||p.get('wlkcid')!==course||p.getAll('wlkcid').length!==1||
          p.getAll('wjid').length!==1||!id||!/^[\w.-]{1,128}$/.test(id)||id==='.'||id==='..')return null;
        return origin+inlinePath+'?'+new URLSearchParams({wjid:id,wlkcid:course});
      }
      // Normal editor uploads, or Learn's inline image/file reader.
      if(!/\.(?:png|jpe?g|gif|webp)$/i.test(u.pathname)&&
        !/^\/[bf]\/(?:wlxt|kc)\/(?:[\w.-]+\/)*(?:(?:get|read|load|show|view|preview|download|display)?(?:img|image|picture|photo)(?:file|download|view)?|download(?:File)?)(?:\/[\w.-]+){0,3}$/i.test(u.pathname))return null;
      u.hash='';
      return u.href;
    }catch{return null}
  }
  async function resource(raw,base,signal,fetchImage){
    if(/^data:/i.test(raw)){
      const head=raw.slice(0,64).match(/^data:(image\/[a-z]+);base64,/i);
      if(!head||!type.test(head[1]))fail('unsupported');
      if(raw.length>Math.ceil(limit/3)*4+1024)fail('large');
      const value=raw.slice(head[0].length).replace(/\s/g,'');
      if(!value||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))fail('invalid');
      return 'data:'+head[1].toLowerCase().replace('/jpg','/jpeg')+';base64,'+value;
    }
    const url=address(raw,base);
    if(!url){
      let local=false;
      try{local=new URL(raw,origin).origin===origin}catch{}
      fail(local?'address':'external');
    }
    const r=await fetchImage(url,{mode:'same-origin',credentials:'same-origin',redirect:'error',
      cache:'no-store',referrerPolicy:'same-origin',signal});
    if(r.status===401)throw Object.assign(Error('请重新登录网络学堂。'),{requiresLogin:true});
    if(!r.ok||!r.body)fail('network');
    const mime=(r.headers.get('Content-Type')||'').split(';')[0].trim().toLowerCase();
    // The common download endpoint may use generic attachment MIME types.
    // Require a raster signature here and a matching ImageIO type in Swift.
    if(!type.test(mime)&&mime!=='application/octet-stream'&&new URL(url).pathname!==inlinePath){
      await r.body.cancel();fail('invalid');
    }
    if(Number(r.headers.get('Content-Length'))>limit){await r.body.cancel();fail('large')}
    const reader=r.body.getReader(),chunks=[];
    let size=0;
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>limit){await reader.cancel();fail('large')}
      chunks.push(value);
    }
    const blob=new Blob(chunks);
    const b=new Uint8Array(await blob.slice(0,12).arrayBuffer());
    const format=b[0]===137&&b[1]===80?'png':b[0]===255&&b[1]===216?'jpeg':
      b[0]===71&&b[1]===73?'gif':b[0]===82&&b[1]===73&&b[8]===87?'webp':null;
    if(!format)fail('invalid');
    return new Promise((resolve,reject)=>{
      const file=new FileReader();
      file.onload=()=>resolve(file.result);
      file.onerror=()=>reject(Error());
      file.readAsDataURL(blob.slice(0,size,'image/'+format));
    });
  }
  async function read(html,base,rich,fetchImage){
    if(!has(html))return;
    // Keep tags inert. Replace only actual images with positions before
    // running the same list, paragraph and entity conversion as plain text.
    const holder=document.createElement('template');
    holder.innerHTML=/<img[\s/>]/i.test(html)?html:rich.decode(html);
    const marker='\uE000'+crypto.randomUUID()+'\uE001';
    const sources=[];
    for(const node of holder.content.querySelectorAll('img')){
      if(node.closest('script,style,noscript,svg,template,object,iframe,[hidden]')){node.remove();continue}
      if(sources.length>24){node.remove();continue}
      const src=(node.getAttribute('data-src')||node.getAttribute('data-original')||node.getAttribute('src')||'').trim();
      const alt=(node.getAttribute('alt')||'').trim().slice(0,150);
      node.replaceWith(document.createTextNode(marker+sources.length+marker));
      sources.push({src,alt});
    }
    if(!sources.length)return;
    const items=rich.plain(holder.innerHTML).split(marker);
    const parts=[],jobs=[];
    for(let i=0;i<items.length;i++){
      if(i%2===0){
        const text=items[i].trim();
        if(text)parts.push({text});
        continue;
      }
      const index=Number(items[i]),src=sources[index];
      if(!src)continue;
      const item={alt:src.alt};
      parts.push(item);
      if(index>=24)item.issue='large';
      else jobs.push({item,src:src.src});
    }
    if(!jobs.length)return;
    let next=0,left=total;
    const signal=AbortSignal.timeout(12000);
    await Promise.all(Array.from({length:Math.min(3,jobs.length)},async()=>{
      while(next<jobs.length){
        const {src,item}=jobs[next++];
        try{
          if(left<=0)fail('large');
          const data=await resource(src,base,signal,fetchImage);
          const bytes=Math.ceil((data.length-data.indexOf(',')-1)*3/4);
          if(bytes>left)fail('large');
          left-=bytes;
          item.data=data;
        }catch(e){
          if(e.requiresLogin)throw e;
          item.issue=e.issue||'network';
        }
      }
    }));
    return parts;
  }
  return {has,version,address,read,resource,inlinePath};
})();
if(typeof module!=='undefined')module.exports=SchoolImages;
