'use strict';
// One local illustration and one timer. Reuse the SVG tree when the dashboard
// is redrawn. The clock never initiates a sync or writes to the campus data.
const CampusClock=(()=>{
  const scenery=document.getElementById('campusArt').content.firstElementChild;
  const el=id=>scenery.querySelector('#'+id),svgNS='http://www.w3.org/2000/svg';
  let hero=null,pulse,lastHour,refreshHour;
  const shape=(parent,type,attrs={},text='')=>{
    const node=document.createElementNS(svgNS,type);
    for(const key in attrs)node.setAttribute(key,attrs[key]);
    if(text)node.textContent=text;
    parent.append(node);return node;
  };
  function sprig(group,id,x,y,scale,attrs={}){
    shape(el(group),'use',{href:'#'+id,transform:'translate('+x+' '+y+') scale('+scale+')',...attrs});
  }
  let seed=721;
  const random=()=>((seed=seed*16807%2147483647)/2147483647);
  for(let k=0;k<84;k++){
    const x=random()*1040,y=random()*197;
    if(Math.abs(y-(54.5+161.5*((x-520)/420)**2))<37||Math.abs(x-520)<95&&y>83||x>738&&y<76)continue;
    shape(el('stars'),'circle',{cx:x,cy:y,r:.45+random()*.95,opacity:.24+random()*.65,fill:'#fff5e9'});
  }
  for(const [x,y,s] of [[126,45,.8],[279,34,.44],[423,114,.47],[674,35,.64],[800,145,.58],[739,25,.66],[208,161,.45],[738,96,.28]])sprig('stars','spark',x,y,s);
  for(let n=0;n<34;n++){
    const x=n*31+random()*14;
    sprig('farTrees','tree',x,263+random()*5,.27+random()*.26,{opacity:.42+random()*.38});
  }
  for(const [x,y,s] of [[214,263,.69],[276,269,.64],[340,265,.52],[519,265,.47],[702,262,.53],[767,261,.67],[830,265,.66]])sprig('farTrees','tree',x,y,s,{opacity:.85});
  for(const [x,y,s] of [[90,265,.54],[950,265,.65],[23,266,1.44],[1019,261,1.57],[110,270,.57],[920,261,.47],[171,273,.49],[868,267,.47]])sprig('nearTrees','tree',x,y,s);
  for(const [x,y,s,color] of [[256,275,.9,'bush2'],[319,276,.6,'bush1'],[712,275,.77,'bush1'],[795,272,1.07,'bush2'],[176,286,1.14,'bush1'],[858,284,1.02,'bush1'],[90,296,1.83,'bush2'],[964,303,2.04,'bush2'],[17,314,1.77,'bush3'],[200,319,1.6,'bush3'],[1030,319,1.88,'bush3'],[891,323,1.46,'bush3']]){
    sprig('nearTrees','bush',x,y,s,{color:'var(--'+color+')'});
  }
  // The same quadratic curve positions every tick and both celestial bodies.
  function point(f){
    const x=140+760*f;
    return [x,54.5+161.5*((x-520)/420)**2];
  }
  const dial=el('indices');
  for(let i=0;i<=12;i++){
    const [x,y]=point(i/12),major=i%3===0;
    const a=shape(dial,'g',{transform:'translate('+x+' '+y+')'});
    if(major){
      shape(a,'path',{d:'M0 -5V5',transform:'rotate('+Math.atan((x-520)*323/176400)*180/Math.PI+')',stroke:'var(--letters)','stroke-width':1.9,'stroke-linecap':'round'});
      shape(a,'text',{x:i===0?-10:i===12?10:0,y:-27,'font-family':'Georgia,Times New Roman,serif','font-size':21,'font-weight':500,'text-anchor':'middle',fill:'var(--letters)'},['VI','IX','XII','III','VI'][i/3]);
    }else shape(a,'circle',{r:2.15,fill:'var(--letters)',opacity:.83});
  }
  // Day, twilight, night. Dawn and dusk have the same sky on both sides of the handover.
  const palette={
    zenith:['dbd7ff','a29edc','41437f'],haze:['f2e8fa','ffd6c6','9690d4'],mist:['ffecdc','f7d6e0','d3bce4'],
    track:['a392da','9277ab','e0dcff'],letters:['7562ac','594b8b','efedff'],bird:['8675b7','7869ac','7975bc'],
    hill1:['dbd3f8','dcbede','817dbf'],hill2:['c6b9ed','bd9ccf','6963a6'],
    leaf1:['b4a7e5','aa92cf','726ab2'],leaf2:['8371be','7b63ac','403979'],leafTop:['c9baf0','d6afe0','8b80c2'],bud:['e6d8fc','ffd4dd','bab1e4'],twig:['f8e7f7','ffe2da','cfc8fc'],trunk:['806bb2','775994','4b4484'],
    paving:['baaee6','bca0cf','7466ad'],path:['f7e9ff','f7dff4','aca1e3'],stones:['cfbde9','c4a2d1','8576b5'],
    bush1:['9481ce','9b7dc4','5d5299'],bush2:['b2a1df','bd94c7','766bb3'],bush3:['8071b9','805fab','463e82'],
    panel:['eeeaff','f4e6fc','4d4a8e'],ink:['332b5e','462d68','fbf8ff']
  };
  const channels=Object.entries(palette).map(([key,cols])=>[key,cols.map(c=>c.match(/../g).map(v=>parseInt(v,16)))]);
  function blend(x){const v=Math.max(0,Math.min(1,x));return v*v*(3-2*v)}
  let lastShade='';
  function skyAt(hour){
    const distance=Math.min(Math.abs(hour-6),Math.abs(hour-18));
    const alpha=blend(distance/1.5),night=hour<6||hour>=18;
    const shade=(night?'n':'d')+alpha.toFixed(3)+(hour<12?'e':'w');
    if(lastShade===shade)return;
    lastShade=shade;
    for(const [key,colors] of channels){
      let tint=colors[1].map((value,i)=>Math.round(value*(1-alpha)+colors[night?2:0][i]*alpha));
      // Keep the foreground legible all the way through twilight.
      if(night&&key==='ink')tint=alpha<.61?[44,31,79]:[255,252,255];
      if(night&&key==='letters')tint=alpha<.36?[67,54,116]:[248,245,255];
      hero.style.setProperty('--'+key,'rgb('+tint.join(',')+')');
    }
    hero.classList.toggle('nightClock',night&&alpha>.44);
    // Restore a little contrast where the twilight sky is close to the numeral tint.
    const contrast=night ? .16*4*alpha*(1-alpha):.05*(1-alpha);
    hero.style.setProperty('--dusk-contrast',contrast.toFixed(3));
    el('dawn').setAttribute('cx',hour<12?140:900);
    el('dawn').style.opacity=.86*(1-alpha);
    el('stars').style.opacity=night ? .17+.83*alpha:.17*(1-alpha);
    el('birds').style.opacity=night ? .48*(1-alpha):.48+.46*alpha;
    el('clouds').style.opacity=night ? .41-.31*alpha:.41+.16*alpha;
    el('uplight').style.opacity=night ? .66+.32*alpha:.66*(1-alpha);
  }

  const motionOff=matchMedia('(prefers-reduced-motion: reduce)');
  const panel=el('digital'), clockDigits=[];
  // a–f run clockwise from the top, g is the central bar. Only draw lit segments.
  const segments={
    a:'M1.9 .2H22.1L17.2 5.1H6.8Z',
    b:'M23.8 1.9V16.1L21.35 18.55 18.9 16.1V6.8Z',
    c:'M23.8 38.1V23.9L21.35 21.45 18.9 23.9V33.2Z',
    d:'M1.9 39.8H22.1L17.2 34.9H6.8Z',
    e:'M.2 38.1V23.9L2.65 21.45 5.1 23.9V33.2Z',
    f:'M.2 1.9V16.1L2.65 18.55 5.1 16.1V6.8Z',
    g:'M3.4 20L5.85 17.55H18.15L20.6 20 18.15 22.45H5.85Z'
  };
  const numeralPaths=['abcdef','bc','abdeg','abcdg','bcfg','acdfg','acdefg','abc','abcdefg','abcdfg']
    .map(bars=>[...bars].map(bar=>segments[bar]).join(''));
  function renderNumeral(face,value){
    const svg=face.firstElementChild;
    // Balance the two narrow bars of 1 without shifting the other digits.
    svg.setAttribute('viewBox',value==='1'?'8 0 24 40':'0 0 24 40');
    svg.firstElementChild.textContent=value;
    svg.lastElementChild.setAttribute('d',numeralPaths[value]||'');
  }
  for(let i=0;i<6;i++){
    if(i===2||i===4){
      const colon=document.createElement('span');colon.className='clockDots';panel.append(colon);
      const svg=shape(colon,'svg',{viewBox:'0 0 10 40'});
      shape(svg,'title',{},':');
      for(const y of [9,26])shape(svg,'rect',{x:2.5,y,width:5,height:5,rx:1.1});
    }
    const cell=document.createElement('span');
    cell.className='digit';
    for(const face of ['current','previous']){
      const glyph=document.createElement('span');
      glyph.className=face;cell.append(glyph);
      const svg=shape(glyph,'svg',{viewBox:'0 0 24 40'});
      shape(svg,'title');shape(svg,'path');
    }
    panel.append(cell);
    clockDigits.push(cell);
  }
  function settle(cell){
    clearTimeout(cell.finishTimer);
    cell.classList.remove('turn');
    renderNumeral(cell.lastElementChild,'');
  }
  panel.addEventListener('animationend',event=>{
    if(event.animationName==='unfold')settle(event.target.parentElement);
  });
  function finishTurns(){clockDigits.forEach(settle)}
  motionOff.addEventListener('change',finishTurns);
  let lastSecond=-1;
  function setClock(second,animate){
    if(second===lastSecond)return;
    const label=[Math.floor(second/3600),Math.floor(second/60)%60,second%60].map(Campus.pad).join(':');
    const clock=el('campusTime'),chars=label.replaceAll(':','');
    clock.dateTime=clock.textContent=label;
    clock.setAttribute('aria-label','北京时间 '+label);
    const flip=animate&&!motionOff.matches&&lastSecond>=0&&second===(lastSecond+1)%86400;
    lastSecond=second;
    clockDigits.forEach((cell,i)=>{
      const next=chars[i],old=cell.dataset.value;
      if(old===next)return;
      cell.dataset.value=next;
      renderNumeral(cell.firstElementChild,next);
      if(!flip||cell.classList.contains('turn')){settle(cell);return}
      renderNumeral(cell.lastElementChild,old);
      cell.classList.add('turn');
      // WebKit can defer animationend when the preview is in the background.
      cell.finishTimer=setTimeout(()=>settle(cell),510);
    });
  }
  function draw(now,animate){
    const second=Math.floor(((now+Campus.zone)%Campus.day)/1000);
    const h=second/3600,day=h>=6&&h<18;
    const [x,y]=point(((second+21600)%43200)/43200);
    skyAt(h);
    el('solar').style.display=day?'':'none';
    el('lunar').style.display=day?'none':'';
    el('orb').setAttribute('transform','translate('+x+' '+y+')');
    el('cut').setAttribute('cx',x);
    el('cut').setAttribute('cy',y);
    setClock(second,animate);
  }
  function stop(){
    clearTimeout(pulse);
    finishTurns();
    lastSecond=-1;
  }
  function tick(animate=false){
    clearTimeout(pulse);
    if(!hero?.isConnected)return;
    const now=Date.now(),hour=Math.floor(now/3600000);
    const hourChanged=lastHour!==hour;
    lastHour=hour;
    draw(now,animate);
    // Align to wall-clock seconds, including after sleep or a system time change.
    if(!document.hidden)pulse=setTimeout(()=>tick(true),1000-Date.now()%1000+6);
    if(hourChanged)refreshHour();
  }
  function mount(host,refresh){
    stop();
    scenery.remove();
    hero=host;
    if(!hero)return;
    refreshHour=refresh;
    hero.prepend(scenery);
    lastHour=Math.floor(Date.now()/3600000);
    lastShade='';
    tick();
  }
  document.addEventListener('visibilitychange',()=>document.hidden?stop():tick());
  window.addEventListener('pageshow',()=>tick());
  window.addEventListener('focus',()=>tick());
  window.addEventListener('pagehide',stop);
  return {mount};
})();
