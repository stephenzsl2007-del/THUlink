'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const pictures=require('../Sources/images');
const campus=require('../Web/model');
const site='https://learn.tsinghua.edu.cn';
const base='/f/wlxt/kcgg/wlkc_ggb/student/beforeViewXs?id=note';
test('The Learn editor downloadFiles image endpoint is bound to the current course and a single file',()=>{
  const detail=base+'&wlkcid=c1';
  const image='/b/wlxt/common/downloadFiles?wjid=file_1&wlkcid=c1';
  for(const path of [image,site+image,image+'&_csrf=old',image+'&extra=ignored'])assert.equal(pictures.address(path,detail),site+image);
  for(const path of [image.replace('c1','c2'),image+'&wjid=other',image+'&wlkcid=other',image.replace('file_1',''),image.replace('file_1','..%2Fx'),'https://other.invalid'+image]){
    assert.equal(pictures.address(path,detail),null);
  }
  assert.equal(pictures.address(image,base),null);
});
test('Recognize encoded and raw editor images without confusing ordinary file links',()=>{
  for(const html of ['<IMG src="a">','&amp;lt;img src=x&amp;gt;','&#60;img alt="插图"&#62;'])
    assert.equal(pictures.has(html),true);
  for(const html of ['<a href="file.png">讲义</a>','image','<imgfile>','',null])assert.equal(pictures.has(html),false);
});
test('Allow only Learn image URLs or the Learn image reader',()=>{
  for(const path of ['/images/slide.PNG','/b/wlxt/kc/wj_wjb/showImage?id=1','/b/kc/wj_wjb/downloadFile/1'])
    assert.equal(pictures.address(path,base),site+path);
  for(const path of ['//other.invalid/a.png','https://learn.tsinghua.edu.cn.other.invalid/a.png','javascript:run()',
      'http://learn.tsinghua.edu.cn/a.png','/b/wlxt/kczy/zy/student/tjzy','/x.svg','//x@learn.tsinghua.edu.cn/a.jpg',
      '/logout','/f/wlxt/admin/remove?file=a.png','/b/wlxt/delete/file','file:///tmp/a.jpg'])
    assert.equal(pictures.address(path,base),null);
});
test('External or oversized images, nonimages and sign-in failures stay separate',async()=>{
  const read=(src,f)=>pictures.resource(src,base,AbortSignal.timeout(1000),f);
  let calls=0;
  for(const src of ['https://example.org/file.png','data:image/svg+xml;base64,aaa','data:image/png;base64,??'])
    await assert.rejects(read(src,()=>{calls++}));
  assert.equal(calls,0);
  assert.equal(await read('data:image/png;base64,AAAA'),'data:image/png;base64,AAAA');
  for(const [res,issue] of [[new Response('<html>'), 'invalid'],
    [new Response('<html>',{headers:{'Content-Type':'image/png'}}),'invalid'],
    [new Response('x',{headers:{'Content-Type':'image/png','Content-Length':9*1024*1024}}),'large'],
    [new Response('',{status:401}),'login']]){
    await assert.rejects(read('/images/file.png',async(url,o)=>{
      assert.equal(url,site+'/images/file.png');
      assert.equal(o.mode,'same-origin');assert.equal(o.credentials,'same-origin');assert.equal(o.redirect,'error');
      return res;
    }),e=>issue==='login'?e.requiresLogin:e.issue===issue);
  }
});
test('An edited notice invalidates its cache even when its title and date are unchanged',()=>{
  const db=campus.fresh();
  const notice={id:'gg:n',courseId:'c',title:'展示顺序',text:'说明',time:1};
  const sync=update=>campus.merge(db,{source:'learn',term:{name:'A'},notes:[{...notice,...update}]});
  sync({attachments:[],attachmentsAt:5,detailVersion:3});sync({});
  assert.equal(db.notes[0].detailVersion,3);
  sync({hasImages:true});assert.equal(db.notes[0].detailVersion,undefined);
  sync({attachments:[],attachmentsAt:8,detailVersion:3});sync({text:'有修改'});
  assert.equal(db.notes[0].detailVersion,undefined);
});
