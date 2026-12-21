'use strict';
// Profile-local, bounded, memory-only. A sync replaces the dashboard's
// record objects even when it only updated the calendar or library.
function pictureCache({limit=12,bytes=32*1024*1024}={}){
  const rows=new Map();
  let used=0;
  const signature=(db,row)=>JSON.stringify([db.term?.name,db.sync.learn?.studentName,
    row.source,row.courseId,row.id,row.time,row.state,row.submitted,row.graded,row.due,
    row.title,row.attachmentName,row.imageRevision,row.text]);
  function drop(id){
    const old=rows.get(id);
    if(old){used-=old.size;rows.delete(id)}
  }
  function get(db,row){
    const hit=rows.get(row.id);
    if(!hit)return;
    if(row.source!=='learn'||db.sync.learn?.signedOut||!row.hasImages||row.detailVersion!==3||
       hit.signature!==signature(db,row)||Date.now()-hit.saved>6*3600000){
      drop(row.id);
      return;
    }
    rows.delete(row.id);
    rows.set(row.id,hit);
    return hit.parts;
  }
  function set(db,row,parts){
    drop(row.id);
    if(row.source!=='learn'||db.sync.learn?.signedOut||!parts?.length||parts.some(p=>p.issue))return;
    const key=signature(db,row);
    const size=2*key.length+parts.reduce((n,p)=>n+(p.data?.length||0)+2*(p.text?.length||0),0);
    if(size>bytes||limit<1)return;
    while(rows.size>=limit||used+size>bytes)drop(rows.keys().next().value);
    rows.set(row.id,{signature:key,size,parts,saved:Date.now()});
    used+=size;
  }
  return {get,set,clear(){rows.clear();used=0}};
}
if(typeof module!=='undefined')module.exports=pictureCache;

const SchoolPictures=(()=>{
  function validate(parts){
    if(!Array.isArray(parts)||!parts.length||parts.length>51)return;
    const items=parts.map(part=>{
      if(typeof part?.text==='string')return {text:part.text};
      const alt=String(part?.alt||'').slice(0,150);
      if(typeof part?.data==='string'&&part.data.length<=11200000&&
         /^data:image\/(?:jpeg|png|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(part.data))
        return {alt,data:part.data};
      return {alt,issue:part?.issue||'invalid'};
    });
    return items.some(item=>!('text' in item))?items:null;
  }
  function preview(thumb,label){
    if($('#pictureViewer'))return;
    const viewer=document.createElement('dialog');
    viewer.id='pictureViewer';
    viewer.setAttribute('aria-label',label);
    viewer.innerHTML='<div class="pictureTools"><strong></strong><button type="button"></button><button type="button" aria-label="关闭图片预览">'+icon('x',18)+'</button></div><div class="pictureCanvas" tabindex="0"></div>';
    viewer.querySelector('strong').textContent=label;
    const [toggle,dismiss]=viewer.querySelectorAll('button');
    const canvas=viewer.querySelector('.pictureCanvas');
    const img=thumb.cloneNode(false);
    canvas.append(img);
    const resize=()=>{
      const big=canvas.classList.contains('zoomed');
      img.style.width=big?Math.max(thumb.naturalWidth,canvas.clientWidth*1.5)+'px':'';
      toggle.textContent=big?'适应窗口':'放大';
      toggle.setAttribute('aria-pressed',String(big));
    };
    const zoom=ev=>{
      const rect=img.getBoundingClientRect();
      const x=ev.target===img?(ev.clientX-rect.x)/rect.width:.5;
      const y=ev.target===img?(ev.clientY-rect.y)/rect.height:0;
      canvas.classList.toggle('zoomed');
      resize();
      canvas.scrollLeft=img.clientWidth*x-canvas.clientWidth/2;
      canvas.scrollTop=img.clientHeight*y-canvas.clientHeight/2;
    };
    toggle.onclick=img.onclick=zoom;
    dismiss.onclick=()=>viewer.close();
    viewer.onclick=e=>{if(e.target===viewer||e.target===canvas)viewer.close()};
    viewer.onclose=()=>{viewer.remove();thumb.closest('button')?.focus({preventScroll:true})};
    document.body.append(viewer);
    viewer.showModal();
    resize();
  }
  function paint(body,items){
    const previous=body.querySelector('.illustrated');
    if(previous?.pictureParts===items)return;
    const content=document.createElement('div');
    content.pictureParts=items;
    content.className='prose schoolProse illustrated';
    let n=0;
    for(const part of items){
      if('text' in part){
        for(const paragraph of part.text.split(/\n{2,}/).filter(Boolean)){
          const line=document.createElement('div');
          line.textContent=paragraph;
          content.append(line);
        }
        continue;
      }
      const label='正文图片 '+(++n);
      const block=document.createElement('div');
      content.append(block);
      const failed=()=>{
        const reason=({unsupported:'请在学堂原页查看此格式的图片',external:'站外图片，请在学堂原页查看',
          address:'学堂图片地址暂不支持，请在原页查看',large:'图片过大，请在学堂原页查看',
          invalid:'未收到有效图片，请刷新重试'})[part.issue]||'暂时无法显示图片，请刷新重试';
        block.className='pictureUnavailable';
        block.textContent=(part.alt||label)+' · '+reason;
      };
      if(!part.data){failed();continue}
      const button=document.createElement('button');
      button.type='button';
      button.className='inlinePicture';
      button.setAttribute('aria-label','正在加载'+label);
      const img=new Image();
      img.alt=part.alt||label;
      img.draggable=false;
      img.onerror=failed;
      img.onload=()=>{
        button.setAttribute('aria-label','放大查看'+label);
        button.onclick=()=>preview(img,label);
      };
      const hint=document.createElement('span');
      hint.innerHTML=icon('search',13)+'放大查看';
      button.append(img,hint);
      block.append(button);
      img.src=part.data;
    }
    const scroll=previous?.scrollTop||0;
    body.replaceChildren(content);
    if(scroll)content.scrollTop=scroll;
  }
  return {validate,paint};
})();
