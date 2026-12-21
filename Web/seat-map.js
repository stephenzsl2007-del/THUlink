'use strict';
// The base illustration is shared by every day. Only uniquely matched live
// choices may open the existing confirmation screen. All other marks are inert.
const SeatMap=(()=>{
  let plan=null;
  const steps=[100,125,150,200,250,300];
  function points(data){
    if(!Array.isArray(data?.geometry)||data.closed)return [];
    const names=new Map(),ids=new Set(),ambiguous=new Set();
    for(const c of data.choices||[]){
      if(names.has(c.name)||ids.has(c.id))ambiguous.add(c.id);
      names.set(c.name,names.has(c.name)?null:c.id);
      ids.add(c.id);
    }
    const all=new Map();
    for(const p of data.geometry)if(p?.name)all.set(p.name,1+(all.get(p.name)||0));
    return data.geometry.filter(p=>p&&typeof p.name==='string'&&p.name&&[p.x,p.y,p.w,p.h].every(Number.isFinite)&&
      p.w>0&&p.h>0&&p.w<=15&&p.h<=20&&p.x>=0&&p.y>=0&&p.x+p.w<=100.01&&p.y+p.h<=100.01
    ).map(p=>{
      const free=p.state==='free'&&typeof p.id==='string'&&!!p.id&&names.get(p.name)===p.id&&
        !ambiguous.has(p.id)&&all.get(p.name)===1;
      const state=free?'free':p.state==='repair'?'repair':'unavailable';
      const short=p.name.match(/\d{1,3}$/)?.[0]||p.name.slice(-3);
      return {...p,state,short};
    });
  }
  function start(section,day){
    plan={section,day,ticket:crypto.randomUUID(),state:'loading',src:'',step:0,hidden:false,pan:[0,0]};
    return plan.ticket;
  }
  function clear(){plan=null}
  function matches(p){
    return !!plan&&p?.section===plan.section&&p.date===plan.day&&p.ticket===plan.ticket;
  }
  function receive(p){
    if(!matches(p))return;
    const current=plan;
    function finish(ok){
      if(plan!==current)return;
      plan.state=ok?'ready':'error';
      plan.src=ok?p.src:'';
      const box=document.getElementById('seatPlan');
      if(box?.dataset.ticket===plan.ticket){
        box.innerHTML=inner();
        // Keep the chosen row in view without pulling the user back from another section.
        const row=box.previousElementSibling,body=document.querySelector('#body');
        if(ok&&row&&body&&row.getBoundingClientRect().top>=body.getBoundingClientRect().top&&
          row.getBoundingClientRect().top<body.getBoundingClientRect().bottom&&box.getBoundingClientRect().bottom>body.getBoundingClientRect().bottom)
          body.scrollTop+=row.getBoundingClientRect().top-body.getBoundingClientRect().top;
      }
    }
    if(typeof p.src!=='string'||!/^data:image\/(?:jpeg|png);base64,/.test(p.src))return finish(false);
    const img=new Image();
    img.onload=()=>finish(img.naturalWidth>0&&img.naturalHeight>0);
    img.onerror=()=>finish(false);
    img.src=p.src;
  }
  function mark(p){
    const free=p.state==='free';
    const tag=free?'button':'span';
    const desc=p.name+' · '+(free?'可选':p.state==='repair'?'维护中':'不可选');
    const attr=free?'type="button" data-a="spot" data-v="'+esc(p.name)+'"':'role="img"';
    const size=Math.min(p.w/Math.max(1.95,p.short.length*.66),p.h*.36,1.42);
    return `<${tag} ${attr} class="mapSeat ${p.state}" style="left:${p.x}%;top:${p.y}%;width:${p.w}%;height:${p.h}%;font-size:${size}cqw" aria-label="${esc(desc)}" data-name="${esc(p.name)}" data-caption="${esc(desc)}">${esc(p.short)}</${tag}>`;
  }
  function inner(){
    if(plan.state==='error')return `<div class="planNote">${icon('info',15)}暂时无法显示馆方底图。${btn('mapRetry','重试','more')}</div>`;
    if(plan.state==='loading')return `<div class="planNote">${icon('sync',15)}正在加载馆方座位图…</div>`;
    const pins=plan.pins||[],scale=steps[plan.step];
    const legend=pins.length?`<div class="mapLegend"><span><i></i>可选</span><span><i></i>不可选</span>${pins.some(p=>p.state==='repair')?'<span><i></i>维护中</span>':''}</div>`:'';
    const header=`<div class="planHeader"><strong>座位图</strong><span class="planDay">${esc(plan.period)}</span>${!plan.hidden?legend:''}
      <div class="planActions">${!plan.hidden?`<div class="mapZoom">
        <button type="button" data-a="mapZoom" data-v="-1" aria-label="缩小座位图" title="缩小" ${plan.step?'':'disabled'}>−</button>
        <button type="button" data-a="mapZoom" data-v="0" aria-label="恢复全图" title="恢复全图">${scale}%</button>
        <button type="button" data-a="mapZoom" data-v="1" aria-label="放大座位图" title="放大" ${plan.step===steps.length-1?'disabled':''}>＋</button>
      </div>`:''}${btn('mapToggle',plan.hidden?'展开地图':'收起地图','more')}</div></div>`;
    if(plan.hidden)return header;
    const caption=pins.length?'悬停查看完整座号，点击绿色座位核对预约。':plan.waiting?'正在读取座位状态…':'底图仅供定位，以可选座号列表为准。';
    return header+`<div class="mapView" tabindex="0" aria-label="${esc(plan.name)}座位图，可放大和滚动">
        <div class="mapCanvas ${pins.length?'':'reference'}" style="width:${scale}%">
          <img alt="${esc(plan.name)}馆方座位底图" src="${plan.src}" draggable="false">
          <button type="button" class="mapBack" data-a="area" data-v="${esc(plan.section)}" aria-label="返回分区列表" title="返回分区列表"></button>
          ${pins.map(mark).join('')}
        </div>
      </div>
      <div class="mapFoot"><span id="seatHint">${caption}</span><small>底图来自清华大学图书馆</small></div>`;
  }
  function view(section,data,waiting){
    if(!plan||plan.section!==section.id)return '';
    plan.name=section.name;
    plan.period=fmt(plan.day)+(data?.from&&data?.end?'　'+data.from+'–'+data.end:'');
    plan.pins=points(data);plan.waiting=waiting;
    const current=plan;
    if(plan.step)requestAnimationFrame(()=>{
      const el=document.querySelector('#seatPlan .mapView');
      if(plan===current&&el)el.scrollTo(...plan.pan);
    });
    return `<section id="seatPlan" data-ticket="${plan.ticket}">${inner()}</section>`;
  }
  function control(action,value){
    const root=$('#seatPlan');
    if(!plan||!root)return;
    if(action==='mapToggle'){
      plan.hidden=!plan.hidden;
      root.innerHTML=inner();
      if(!plan.hidden)root.querySelector('.mapView')?.scrollTo(...plan.pan);
      return;
    }
    const el=root.querySelector('.mapView'),canvas=root.querySelector('.mapCanvas');
    if(!el||!canvas)return;
    const old=steps[plan.step],delta=Number(value);
    plan.step=delta?Math.max(0,Math.min(steps.length-1,plan.step+delta)):0;
    const scale=steps[plan.step],ratio=scale/old;
    const x=(el.scrollLeft+el.clientWidth/2)*ratio-el.clientWidth/2;
    const y=(el.scrollTop+el.clientHeight/2)*ratio-el.clientHeight/2;
    canvas.style.width=scale+'%';
    el.scrollTo(x,y);
    plan.pan=[el.scrollLeft,el.scrollTop];
    const [less,fit,more]=root.querySelectorAll('.mapZoom button');
    fit.textContent=scale+'%';less.disabled=plan.step===0;more.disabled=plan.step===steps.length-1;
  }
  if(typeof document!=='undefined'){
    document.addEventListener('scroll',event=>{
      if(plan&&event.target?.classList?.contains('mapView'))plan.pan=[event.target.scrollLeft,event.target.scrollTop];
    },true);
    function highlight(e,on){
      const target=e.target?.closest?.('.mapSeat,.spotGrid [data-a=spot]');
      const hint=document.getElementById('seatHint');
      if(!target||!hint||!plan)return;
      const name=target.dataset.name||target.dataset.v;
      if(!hint.dataset.base)hint.dataset.base=hint.textContent;
      hint.textContent=on?(target.dataset.caption||name+' · 可选'):hint.dataset.base;
      hint.classList.toggle('lit',on);
      for(const el of document.querySelectorAll('.mapSeat,.spotGrid [data-a=spot]')){
        el.classList.toggle('lit',on&&(el.dataset.name||el.dataset.v)===name);
      }
    }
    for(const type of ['pointerover','focusin','pointerout','focusout'])
      document.addEventListener(type,e=>highlight(e,type==='pointerover'||type==='focusin'));
  }
  return {view,receive,start,clear,matches,control,points};
})();
if(typeof module!=='undefined')module.exports=SeatMap;
