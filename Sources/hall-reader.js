'use strict';
// Called only for the selected service in the school's isolated WebKit world.
// Keep provider URLs, controls and HTML here. Return only display fields.
async function readServicePage(key,role,step,options={}){
  const page=new URL(location.href);
  const host=page.hostname, vpn=host==='webvpn.tsinghua.edu.cn';
  const prefix=vpn?(page.pathname.match(/^\/(?:https?(?:-\d+)?)\/[a-f0-9]{32,}(?=\/)/i)?.[0]||''):'';
  const problem=issue=>{throw Object.assign(Error(),{issue})};
  const text=v=>typeof v==='number'||typeof v==='string'?String(v).replace(/\s+/g,' ').trim().slice(0,220):'';
  const label=e=>text(e?.textContent);
  const all=(root,selector)=>Array.from(root.querySelectorAll(selector));
  const cells=tr=>Array.from(tr.cells).map(label);
  const isLogin=doc=>doc.querySelector('input[type="password"]')||
    /用户登[录陆]超时|登录已过期|请先登录|统一身份认证|清华大学WebVPN/.test(doc.title||'')||
    /用户登[录陆]超时|请重新登[录陆]/.test(doc.body?.textContent?.slice(0,500)||'');
  const trusted=u=>u.origin===page.origin&&!u.username&&!u.password&&u.pathname.startsWith(prefix+'/');
  const resolve=raw=>{
    try{
      const value=raw.replace(/&amp;/g,'&').trim();
      const u=new URL(prefix&&/^\/(?!\/)/.test(value)&&!value.startsWith(prefix+'/')?prefix+value:value,page);
      return trusted(u)?u:null;
    }catch{return null}
  };
  const url=path=>new URL(prefix+path,page.origin);
  async function get(u,json=false,body){
    if(!trusted(u))problem('entry');
    const response=await fetch(u.href,{method:body?'POST':'GET',body,mode:'same-origin',
      credentials:'same-origin',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)});
    if([401,403].includes(response.status))problem('login');
    if(!response.ok)problem('network');
    const bytes=await response.arrayBuffer();
    if(bytes.byteLength>5*1024*1024)problem('format');
    const mode=response.headers.get('content-type')||'';
    const first=new TextDecoder().decode(bytes.slice(0,1024));
    const encoding=/charset\s*=\s*["']?gb(?:18030|2312|k)/i.test(mode+first)?'gb18030':'utf-8';
    const source=new TextDecoder(encoding).decode(bytes);
    if(json&&!source.trimStart().startsWith('<')){
      try{return JSON.parse(source)}catch{problem('format')}
    }
    // A template keeps scripts, images and frames in returned markup inert.
    const t=document.createElement('template');
    t.innerHTML=source;
    const doc=t.content;
    if(isLogin(doc)||/用户登[录陆]超时|请先登录|请重新登[录陆]/.test(label(doc)))problem('login');
    if(json)problem('format');
    return doc;
  }
  const keep=(u,valid)=>{
    if(!u||!trusted(u)||!valid.test(u.pathname.slice(prefix.length)))return -1;
    const links=globalThis.thulinkHallLinks;
    if(links.length>=1000)return -1;
    links.push({key,href:u.href,origin:page.origin});
    return links.length-1;
  };
  function report(doc){
    const rows=[];
    const graduate=role==='yjs';
    for(const table of all(doc,'table[cellspacing="1"],table#table1,table.table-striped')){
      const trs=all(table,'tr'),head=trs.find(tr=>/课程名|课名/.test(label(tr)));
      const names=head?cells(head):[];
      const index=(re,fallback)=>{const i=names.findIndex(name=>re.test(name));return i<0?fallback:i};
      const col=[index(/课[程]?号|课程编码/,0),index(/课程名|课名/,1),index(/^学分$/,2),
        index(/^成绩$|总评成绩|等级成绩/,graduate?4:3),index(/绩点|学分绩/,graduate?5:4),index(/学期|学年/,graduate?6:5)];
      for(const tr of trs){
        if(tr===head||!tr.querySelector('td')||rows.length>=600)continue;
        const c=cells(tr);
        const [code,name,credits,grade,point,term]=col.map(i=>c[i]||'');
        if(!name||/课程名称|^总计|^合计/.test(name)||!term||!/^\d{1,3}(?:\.\d+)?$/.test(credits))continue;
        rows.push({code,name,credits,grade,point,term});
      }
      if(rows.length)return {rows};
    }
    if(/暂无成绩|无成绩记录/.test(doc.textContent||doc.body?.innerText||''))return {rows:[]};
    return null;
  }
  function assessments(doc){
    const source=doc.body?.innerText||doc.textContent||'';
    if(/不是填写问卷时间|不在评[教估]时间|未到评教时间|评估尚未开始/.test(source))return {closed:true,rows:[]};
    const rows=[];
    for(const tr of all(doc,'tbody tr')){
      const c=cells(tr), link=tr.querySelector('a[onclick],button[onclick],a[href]');
      if(c.length<5||!c[2]||!/^(是|否|已评[教估]?|未评[教估]?|已完成|未完成)$/.test(c[4]))continue;
      const action=link?.getAttribute('onclick')?.match(/\b\w*Body\s*\(\s*['"]([^'"]+)['"]/)?.[1];
      const dest=resolve(action||link?.getAttribute('href')||'');
      const complete=/^(是|已)/.test(c[4]);
      const index=!complete&&dest&&!/submit|save|zancun|delete/i.test(dest.pathname)?
        keep(dest,/^\/jxpg\/f\/jxpg\/wj\/xs\/[\w./-]+$/):-1;
      rows.push({name:c[2],complete,index});
      if(rows.length>=200)break;
    }
    if(rows.length||/暂无.*问卷|暂无.*评估|没有需要评估/.test(source))return {rows};
    return null;
  }
  function buildings(doc){
    const links=[],seen=new Set();
    for(const a of all(doc,'a[href*="classroom="]')){
      const u=resolve(a.getAttribute('href'));
      if(!u||u.pathname!==prefix+'/pk.classroomctrl.do'||u.searchParams.get('m')!=='qyClassroomState')continue;
      const raw=u.search.match(/[?&]classroom=([^&]+)/)?.[1];
      const week=Number(u.searchParams.get('weeknumber'));
      const name=label(a);
      if(!raw||!/^(?:%[\da-f]{2}|[\w+.-]){1,180}$/i.test(raw)||!name||seen.has(name)||
        !Number.isInteger(week)||week<1||week>60)continue;
      seen.add(name);
      links.push({name,week,raw});
      if(links.length>=100)break;
    }
    return links;
  }
  function weekSelect(doc){
    return doc.querySelector('select#weeknumber,select[name="weeknumber" i]')||
      all(doc,'select').find(el=>Array.from(el.options).some(o=>/第\s*\d+\s*周/.test(label(o))));
  }
  const weekNo=el=>Number(label(el)?.match(/第\s*(\d+)\s*周/)?.[1]||el?.value||0);
  const roomRow=r=>r.cells.length===43&&label(r.cells[0])&&!/教室.{0,2}节次/.test(label(r.cells[0]))&&r.cells[1].tagName==='TD';
  function grid(doc,choice,week){
    const menu=weekSelect(doc);
    const weeks=Array.from(menu?.options||[]).map(weekNo).filter(n=>Number.isInteger(n)&&n>0&&n<=60);
    const selected=weekNo(menu?.selectedOptions?.[0]);
    if((selected&&selected!==week)||(weeks.length&&!weeks.includes(week)))problem('expired');
    const dates=all(doc,'[colspan="6"]').map(el=>label(el).match(/[（(]([^）)]+)[）)]/)?.[1])
      .filter(Boolean).slice(0,7);
    const marks={onteaching:'课',onexam:'考',onborrowed:'借',ondisabled:'停'};
    const rows=[];
    for(const tr of all(doc,'table tr')){
      if(!roomRow(tr))continue;
      const [room,...blocks]=Array.from(tr.cells);
      const legacy=!!tr.closest('#scrollContent');
      const states=blocks.map(td=>{
        if(td.colSpan!==1)return '未知';
        // A normal week has ~18,000 cells. Avoid selector walks and class
        // list allocations when the school's tooltip already gives the state.
        const tip=td.title||td.getAttribute('aria-label')||(td.firstElementChild&&td.querySelector('[title]')?.title)||label(td);
        if(/已约|已预约/.test(tip))return '已约';
        if(/屏蔽|禁用|停用/.test(tip))return '停';
        if(/考试/.test(tip))return '考';
        if(/借用/.test(tip))return '借';
        if(/有课|上课/.test(tip))return '课';
        const flags=td.className&&td.className!=='colBound'?Array.from(td.classList).filter(t=>t!=='colBound'):[];
        if(flags.length===1&&Object.hasOwn(marks,flags[0]))return marks[flags[0]];
        if(tip.trim()==='空闲')return '空';
        if(!tip&&!flags.length&&legacy&&!td.querySelector('img,input,svg,a'))return '空';
        return '未知';
      });
      const name=label(room);
      const building=choice?.name||label(room.querySelector('a[title*="地图"],a'))||
        text(name.replace(/[\s-]*[A-Za-z]?\d.*$/,'')||'其他');
      rows.push({name,building,states});
      if(rows.length>=600)break;
    }
    if(!rows.length||dates.length!==7||!week)problem('classTable');
    return {rows,dates,week,weeks:weeks.length?weeks:[week],building:choice?.name||'全部教学楼',wholeWeek:!choice};
  }
  // New academic portal: the initial view can be a filter form with no
  // building links. Only activate the exact classroom search, once for this
  // request. Never submit a reservation, an evaluation or a login form.
  async function weeklyForm(){
    const menu=weekSelect(document);
    if(!menu)return null;
    const available=Array.from(menu.options);
    const chosen=weekNo(menu.selectedOptions[0]);
    const week=options.week??chosen;
    const target=available.find(o=>weekNo(o)===week);
    if(!target||!Number.isInteger(week)||week<1||week>60)return null;
    const resultRow=()=>all(document,'table tr').find(roomRow);
    const previous=resultRow();
    if(chosen===week&&previous&&(!options.reload||options.searched))return grid(document,null,week);
    if(!/教室使用情况查询/.test(document.title)&&!/教学楼教室/.test(document.body?.textContent||''))return null;
    if(options.searched)problem('classTable');
    const controls=all(document,'input[type=button],input[type=submit],button,a').filter(el=>
      text(label(el)||el.value).replace(/\s/g,'')==='查询'&&!el.disabled);
    if(controls.length!==1)problem('classForm');
    const button=controls[0],form=button.form||button.closest('form');
    const targetURL=resolve(button.getAttribute('formaction')||form?.getAttribute('action')||page.href);
    if(!targetURL||!/^\/(?:pk\.classroomctrl|portal3rd)\.do$/.test(targetURL.pathname.slice(prefix.length))||
      (form&&form.querySelector('input[type=password],input[type=file]')))problem('classForm');
    // A navigation ends this JS call. The native delegate then parses the
    // returned document. An in-page update is handled in the same document.
    menu.selectedIndex=target.index;
    button.click();
    const finish=Date.now()+12000;
    do{
      await new Promise(resolve=>setTimeout(resolve,200));
      const row=resultRow();
      if(row&&row!==previous)return grid(document,null,week);
    }while(Date.now()<finish);
    problem('timeout');
  }
  try{
    if(page.protocol!=='https:'||page.username||page.password||page.port||
       !host.endsWith('.tsinghua.edu.cn')||(vpn&&!prefix))problem('entry');
    if(isLogin(document))problem('login');
    if(step==='list')globalThis.thulinkHallLinks=[];
    if(key==='academic'&&host==='www.tsinghua.edu.cn'&&page.pathname.startsWith('/jwc/')){
      const rows=[],seen=new Set();
      const add=(doc,type)=>{
        for(const a of all(doc,'a[href]')){
          const dest=resolve(a.getAttribute('href'));
          if(!dest||seen.has(dest.href))continue;
          const title=text(a.getAttribute('title'))||label(a);
          const name=title.replace(/^\d{4}[.\-/]\d{1,2}[.\-/]\d{1,2}\s*/,'');
          if(!name)continue;
          const index=keep(dest,/^\/jwc\/info\/\d+\/\d+\.htm$/);
          if(index<0)continue;
          seen.add(dest.href);
          const date=label(a.closest('li')||a).match(/\d{4}[.\-/]\d{1,2}[.\-/]\d{1,2}/)?.[0]||'';
          rows.push({name,date,index,type});
        }
      };
      add(document,'办事指南');
      try{add(await get(url('/jwc/dfasdf/xggg.htm')),'教务公告')}catch{if(rows.length)return {rows,partial:true}}
      if(!rows.length)problem('format');
      return {rows};
    }
    const academicHost=['zhjw.cic.tsinghua.edu.cn','academic.tsinghua.edu.cn','zhjw.tsinghua.edu.cn'].includes(host);
    if(['transcript','fitness','classrooms'].includes(key)&&!vpn&&!academicHost&&
       !/^\/(?:cj\.cjCjbAll|portal3rd|pk\.classroomctrl|tyjx\.tyjx_tc_xscjb)\.do$/.test(page.pathname))problem('entry');
    if(key==='transcript'){
      const path=role==='yjs'?'/cj.cjCjbAll.do?m=yjs_cjdcx&cjdlx=zw':'/cj.cjCjbAll.do?m=bks_cjdcx&cjdlx=zw&flag=di1';
      const data=report(document)||report(await get(url(path)));
      if(!data)problem('format');
      return data;
    }
    if(key==='evaluation'&&(page.pathname.includes('/jxpg/')||vpn||host.startsWith('jxpg.'))){
      const data=assessments(document)||assessments(await get(url('/jxpg/f/jxpg/wj/xs/pgkcList')));
      if(!data)problem('format');
      return data;
    }
    if(key==='classrooms'){
      if((academicHost||vpn)&&!buildings(document).length){
        const weekData=await weeklyForm();
        if(weekData)return weekData;
      }
      if(step==='list'){
        let entries=buildings(document);
        if(!entries.length)entries=buildings(await get(url('/portal3rd.do?url=/portal3rd.do&m=jasJy_Xs_Js_index')));
        if(!entries.length)problem('format');
        globalThis.thulinkBuildings=entries;
        return {buildings:entries.map(({name,week})=>({name,week}))};
      }
      const choice=globalThis.thulinkBuildings?.[options.index];
      const week=options.week;
      if(!choice||!Number.isInteger(week)||week<1||week>60)problem('expired');
      // Preserve the school's original encoding of the building name.
      const dest=url('/pk.classroomctrl.do?m=qyClassroomState&classroom='+choice.raw+'&weeknumber='+week);
      return grid(await get(dest),choice,week);
    }
    if(key==='fitness'){
      const d=await get(url('/tyjx.tyjx_tc_xscjb.do?m=jsonCj'),true);
      if(String(d?.success)==='false')return {rows:[]};
      const fields={zf:'总分',bzf:'标准分',fjf:'附加分',sfmc:'是否免测',sg:'身高',tz:'体重',fhl:'肺活量',
        bbmp:'800 米',yqmp:'1000 米',wsmp:'50 米',ldty:'立定跳远',zwtqq:'坐位体前屈',ywqz:'仰卧起坐',ytxs:'引体向上',tykcj:'体育课成绩'};
      const rows=Object.entries(fields).map(([k,name])=>({name,value:text(d?.[k])})).filter(r=>r.value);
      if(!rows.length)problem('format');
      return {rows};
    }
    if(key==='invoice'&&(vpn||page.pathname.startsWith('/invoiceSys/')||host.startsWith('invoice.'))){
      const pageNo=step==='page'?options.page:1;
      if(!Number.isInteger(pageNo)||pageNo<1||pageNo>1000)problem('entry');
      const d=await get(url('/invoiceSys/getList.do'),true,
        new URLSearchParams({page:String(pageNo),limit:'20',columnName:'inv_date',sort:'desc'}));
      if(!Array.isArray(d?.data)||!Number.isSafeInteger(+d.count)||+d.count<0)problem('format');
      const rows=d.data.slice(0,20).map(r=>({name:text(r.financial_item_name)||text(r.inv_typeStr)||'电子发票',
        date:text(r.inv_date),value:text(r.inv_amount)}));
      return {rows,count:+d.count,page:pageNo};
    }
    problem('entry');
  }catch(e){return {issue:e.issue||(e.name==='TimeoutError'?'timeout':e instanceof TypeError?'network':'format')}}
}
if(typeof module!=='undefined')module.exports=readServicePage;
