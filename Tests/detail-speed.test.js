'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const pictureCache=require('../Web/pictures');
const campus=require('../Web/model');
const images=require('../Sources/images');
const term={name:'春季'};
const db=()=>({...campus.fresh(),term,sync:{learn:{time:1,studentName:'甲'}}});
const note=(id='a')=>({source:'learn',title:'公告',id:'gg:'+id,courseId:'c',text:'顺序',
  attachments:[],attachmentsAt:10,detailVersion:3,hasImages:true,imageRevision:'v1'});
const parts=[{text:'说明'},{data:'data:image/png;base64,abc'}];
test('Pictures survive other selections, a structured clone and an unchanged sync',()=>{
  const m=pictureCache(),d=db(),r=note();
  d.notes.push(r);
  m.set(d,r,parts);
  m.set(d,note('b'),parts);
  const updated=campus.merge(structuredClone(d),{source:'learn',studentName:'甲',term,notes:[
    {id:'gg:a',courseId:'c',title:r.title,text:r.text,hasImages:true,imageRevision:'v1'}]});
  assert.equal(m.get(updated,updated.notes[0]),parts);
  assert.equal(JSON.stringify(updated).includes('data:image'),false);
  m.clear();assert.equal(m.get(d,r),undefined);
});
test('Evict least recently viewed entries, bound memory and never store a broken picture',()=>{
  const m=pictureCache({limit:2}),d=db(),a=note('a'),b=note('b'),c=note('c');
  m.set(d,a,parts);m.set(d,b,parts);m.get(d,a);m.set(d,c,parts);
  assert.equal(m.get(d,b),undefined);assert.equal(m.get(d,a),parts);
  m.set(d,b,[{issue:'invalid'}]);assert.equal(m.get(d,b),undefined);
  const tiny=pictureCache({bytes:512});
  tiny.set(d,b,[{data:'x'.repeat(550)}]);assert.equal(tiny.get(d,b),undefined);
});
test('Do not reuse a stale image across account, term, course, body or artwork changes',()=>{
  for(const edit of [
    (d,r)=>d.sync.learn.studentName='乙',(d,r)=>d.sync.learn.signedOut=true,
    (d,r)=>d.term={name:'秋季'},(d,r)=>r.courseId='other',(d,r)=>r.text='修改',
    (d,r)=>r.imageRevision='v2',(d,r)=>r.hasImages=false,(d,r)=>delete r.detailVersion
  ]){
    const m=pictureCache(),d=db(),r=note();m.set(d,r,parts);edit(d,r);assert.equal(m.get(d,r),undefined);
  }
});
test('Retrying attachments never extends the lifetime of old artwork',()=>{
  const m=pictureCache(),d=db(),r=note(),now=Date.now;
  try{
    const saved=now();
    Date.now=()=>saved;
    m.set(d,r,parts);
    r.attachmentsAt=0;
    Date.now=()=>saved+310000;
    assert.equal(m.get(d,r),parts);
    Date.now=()=>saved+6*3600000+1;
    assert.equal(m.get(d,r),undefined);
  }finally{Date.now=now}
});
test('Swapping just the editor image invalidates the previous cache without returning its URL',async()=>{
  const check=id=>images.version('<img src="https://learn.tsinghua.edu.cn/images/'+id+'.png">');
  const a=await check('before'),b=await check('after');
  assert.deepEqual(a,await check('before'));
  assert.match(a.imageRevision,/^[a-f0-9]{64}$/);assert.notEqual(a.imageRevision,b.imageRevision);
  assert.deepEqual(await images.version('plain'),{hasImages:false});
  const d=db();d.notes=[{...note(),...a}];
  const row={title:'公告',id:'gg:a',text:'顺序',courseId:'c',...b};
  campus.merge(d,{source:'learn',term,notes:[row],studentName:'甲'});
  assert.equal(d.notes[0].detailVersion,undefined);
});
