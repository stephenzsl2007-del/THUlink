'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../Sources/PortalLogin.swift'),'utf8');
const script=source.match(/static let loginForm = #"""([\s\S]+?)"""#/)[1];
const page='https://id.tsinghua.edu.cn/do/off/ui/auth/login/form/'+'a'.repeat(32)+'/0';
function fixture(){
  const space={};
  const input={getClientRects:()=>[{}],matches:()=>false,value:'',dispatchEvent(e){space.events.push(e.type)}};
  const name={...input},secret={...input},trust={...input,name:'singleLogin',type:'checkbox',checked:false};
  const button={...input,innerText:'登录',click(){space.count++}};
  const form={contains:el=>el===button,innerText:'用户密码登录',target:'',method:'post',action:'https://id.tsinghua.edu.cn/do/off/ui/auth/login/check',
    querySelector:s=>s.includes('#i_user')?name:secret,querySelectorAll:s=>s.startsWith('a.')?[button]:space.inputs};
  name.form=secret.form=form;
  const location=new URL(page);
  Object.assign(space,{location,window:{},Event,events:[],getComputedStyle:()=>({visibility:'visible'}),isSecureContext:true,
    expected:location.href,document:{querySelector:()=>form},checkOnly:false,count:0,inputs:[name,secret,trust],
    username:'fixture',password:'Test " sample'});
  space.top=space.window;
  return {space,form,button,trust,name,secret,run:()=>vm.runInNewContext('(function(){'+script+'})()',space,{timeout:400})};
}
test('Readiness never fills fields. Explicit renewal on a clean form clicks once and leaves browser trust untouched',()=>{
  const v=fixture();
  v.space.checkOnly=true;
  assert.equal(v.run(),true);assert.equal(v.space.count,0);
  assert.equal(v.name.value+v.secret.value,'');
  v.space.checkOnly=false;
  assert.equal(v.run(),true);
  assert.equal(v.name.value,v.space.username);assert.equal(v.secret.value,v.space.password);
  assert.equal(v.trust.checked,false);
  assert.deepEqual(v.space.events,['input','change','input','change']);
  assert.equal(v.run(),false);assert.equal(v.space.count,1);
});
test('Stop before filling when navigation, target or form changed or the school needs verification',()=>{
  for (const change of [
    v=>v.space.top={},v=>v.space.isSecureContext=false,
    v=>v.space.location=new URL(page+'/1'),
    v=>{v.space.location=new URL('https://learn.tsinghua.edu.cn'+v.space.location.pathname);v.space.expected=v.space.location.href},
    v=>v.form.action='https://example.org/',v=>v.form.target='_blank',v=>v.form.method='get',
    v=>v.form.innerText='请完成双因子认证',v=>v.form.innerText='请输入验证码',
    v=>v.space.inputs.push({type:'text',getClientRects:()=>[{}]}),
    v=>v.button.innerText='授权',v=>v.name.readOnly=true,v=>v.name.form=null
  ]){
    const v=fixture();change(v);assert.equal(v.run(),false);assert.equal(v.space.count,0);
    assert.equal(v.name.value+v.secret.value,'');
  }
});
const C=require('../Web/model'),S=require('../Web/sync');
test('Overnight expiry recovers on timer and wake, even with every school feed marked paused',()=>{
  const db=C.fresh(), now=C.at('2026-12-20','22:43');
  for(const k of ['learn','info','seats'])db.sync[k]={time:now-1200,needsLogin:true,attempt:now};
  const sources=login=>S.due(db,30,false,now+11*3600000,login).map(x=>x.source);
  assert.deepEqual(sources('off'),[]);
  assert.deepEqual(sources('removal'),[]);
  for(const mode of ['enabled','locked','paused']){
    assert.deepEqual(sources(mode),['learn','info']);
    assert.equal(S.next(db,30,mode),now+1800000);
    assert.deepEqual(S.due(db,30,false,now+1799999,mode),[]);
    assert.deepEqual(S.due(db,0,false,now+11*3600000,mode),[]);
  }
  S.logout(db);
  assert.deepEqual(sources('enabled'),[]);
});
test('Only opted-in, connected sources remain eligible for read-only recovery',()=>{
  const db=C.fresh(), now=Date.now();
  db.sync.registrar={time:now,needsLogin:true,learnCalendar:true};
  db.sync.info={time:now,signedOut:true};
  db.sync.file={time:now};
  const plans=S.due(db,30,false,now+1800000,'enabled');
  assert.equal(plans.length,1);assert.equal(plans[0].source,'registrar');
  assert.ok(plans[0].learnCalendar);
  S.failed(db,'registrar',false,now+1800000);
  assert.equal(S.next(db,30,'enabled'),now+3600000);
});
test('Changed form action after input stops the submission and clears both fields',()=>{
  const v=fixture();
  v.name.dispatchEvent=()=>{v.form.action='https://example.org/'};
  assert.equal(v.run(),false);assert.equal(v.name.value+v.secret.value,'');assert.equal(v.space.count,0);
});
function inspect(key,origin,innerText,password=null){
  const code=source.split('static let '+key+' = #"""')[1].split('"""#')[0];
  const window={};
  return vm.runInNewContext('(function(){'+code+'})()',{window,top:window,isSecureContext:true,location:new URL(origin),document:{body:{innerText},querySelector:()=>password}});
}
test('Only a school verification page with no populated credential field can be resumed',()=>{
  assert.equal(inspect('signInResult',page,'请输入短信验证码'),'verification');
  assert.equal(inspect('signInResult',page,'验证码',{value:'fixture'}),'stalled');
  assert.equal(inspect('signInResult',page,'密码错误，请重新登录'),'rejected');
  assert.equal(inspect('signInResult','https://example.org','请输入短信验证码'),'interrupted');
});
test('A ready school dashboard confirms authentication independently of later list parsing',()=>{
  const a='https://learn.tsinghua.edu.cn/f/wlxt/index/course/student/',b='https://info.tsinghua.edu.cn/f/info/gxfw_fg/common/index';
  const t='设置 课程搜索 我的课程';
  assert.equal(inspect('signedInView',a,t),true);
  assert.equal(inspect('signedInView',b,'我的工作台 校内资讯'),true);
  for(const args of [[a,t,{}],[a,'登录已过期 '+t],[a,'登录'],[page,t],['https://example.org/f/wlxt/',t]])
    assert.equal(inspect('signedInView',...args),false);
});
test('A school-prefilled username must be an exact match before the password is used',()=>{
  for(const frozen of [true,false]){
    const v=fixture();
    v.name.value=v.space.username;v.name.readOnly=frozen;
    v.space.checkOnly=true;
    assert.equal(v.run(),true);assert.equal(v.secret.value,'');
    v.space.checkOnly=false;
    assert.equal(v.run(),true);assert.equal(v.space.count,1);
    assert.deepEqual(v.space.events,['input','change']);
    const different=fixture();
    different.name.value='different';different.name.readOnly=frozen;
    assert.equal(different.run(),false);assert.equal(different.secret.value,'');
    assert.equal(different.space.count,0);assert.equal(different.name.value,'different');
    const occupied=fixture();occupied.name.value=occupied.space.username;occupied.secret.value='user-entry';
    assert.equal(occupied.run(),false);assert.equal(occupied.secret.value,'user-entry');
  }
});
