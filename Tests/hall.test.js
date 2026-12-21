'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const action=require('../Sources/actions');
const read=require('../Sources/hall-reader');

test('Only follow a unique school registration entry, never an enrollment action',async()=>{
  const run=async links=>{
    let opened=false;
    global.location={href:'https://info.tsinghua.edu.cn/f/info/gxfw_fg/common/index',assign:u=>{opened=u}};
    global.document={querySelectorAll:()=>links.map(([innerText,url])=>({innerText,getAttribute:()=>url}))};
    const message=await action('service',{service:'registration'});
    return {opened,message};
  };
  const allowed='https://example.tsinghua.edu.cn/xklogin.do';
  const blocked=[['选课系统','javascript:bad()'],['选课系统','https://other.example/xklogin.do'],
    ['选课系统','https://example.tsinghua.edu.cn/submit.do'],['退课',allowed],['选课系统','http://example.tsinghua.edu.cn/xklogin.do']];
  assert.equal((await run(blocked)).opened,false);
  assert.deepEqual(await run([...blocked,['选课系统',allowed]]),{opened:allowed,message:'opening'});
  assert.equal((await run([['进入选课',allowed],['选课系统',allowed+'?other=1']])).opened,false);
});
test('Fail closed on a non-school, wrong service, unexpected redirect or login page',async()=>{
  let requested=0;
  global.fetch=async()=>{requested++;return new Response(null,{status:401})};
  global.document={querySelector:()=>null,querySelectorAll:()=>[],title:''};
  for(const p of ['http://zhjw.cic.tsinghua.edu.cn/','https://tsinghua.edu.cn.other.test/',
    'https://id.tsinghua.edu.cn/','https://webvpn.tsinghua.edu.cn/']){
    global.location=new URL(p);
    assert.equal((await read('classrooms','bks','list')).issue,'entry');
  }
  global.location=new URL('https://zhjw.cic.tsinghua.edu.cn/');
  global.document.querySelector=()=>({});
  assert.equal((await read('transcript','bks','list')).issue,'login');
  assert.equal(requested,0);
  global.document.querySelector=()=>null;
  assert.equal((await read('transcript','bks','list')).issue,'login');
  assert.equal(requested,1);
});
test('An old academic entry uses HTTPS on the same host or is rejected locally',async()=>{
  let visited='';
  global.location={href:'https://info.tsinghua.edu.cn/f/info/home',assign:v=>{visited=v}};
  global.document={querySelector:()=>({content:'sample'}),documentElement:{innerHTML:''}};
  for(const raw of ['http://other.tsinghua.edu.cn/test','http://zhjw.cic.tsinghua.edu.cn:8808/test','http://zhjw.cic.tsinghua.edu.cn.invalid/test']){
    global.fetch=async()=>Response.json({object:{roamingurl:raw}});
    assert.equal(await action('service',{service:'A'.repeat(32)}),'unavailable');
    assert.equal(visited,'');
  }
  global.fetch=async()=>Response.json({object:{roamingurl:'http://zhjw.cic.tsinghua.edu.cn/test'}});
  assert.equal(await action('service',{service:'A'.repeat(32)}),'opening');
  assert.equal(visited,'https://zhjw.cic.tsinghua.edu.cn/test');
});
test('All service and dashboard actions stay in app, including new-window actions',()=>{
  const source=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
  for(const dir of ['Sources','Web']){
    for(const name of fs.readdirSync(path.join(__dirname,'..',dir)).filter(n=>/\.(js|swift)$/.test(n))){
      assert.doesNotMatch(source(dir+'/'+name),/NSWorkspace\.shared\.open\(|window\.open\(|case ["']external["']:/,name);
    }
  }
  assert.match(source('Sources/Portal.swift'),/createWebViewWith[\s\S]*?Self\.isSchool\(u\).*w\.load\(action\.request\)/);
  assert.doesNotMatch(source('Web/desk.js'),/localStorage|sessionStorage|post\('save'|document\.cookie/);
});
