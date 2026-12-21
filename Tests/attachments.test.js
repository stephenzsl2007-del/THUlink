'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const api=require('../Sources/attachments');
const action=require('../Sources/actions');
const read=require('../Sources/reader');
const C=require('../Web/model');
const learn='https://learn.tsinghua.edu.cn',info='https://info.tsinghua.edu.cn';
const link='/b/wlxt/kczy/zy/student/downloadFile?wjid=f2';
const hw={kind:'hw',courseId:'c1',id:'a1'};
const notice={kind:'gg',courseId:'c1',id:'n1'};
const news={kind:'info',id:'x1'};
const viewer=(path,key)=>'/f/wlxt/kc/wj_wjb/student/openNewWindow?fileId='+key+'&mk=example&sfgk=0&downloadUrl='+encodeURIComponent(path);
const assignment='/b/wlxt/kczy/zy/student/downloadFile/c1/f2';
const announcement='/b/wlxt/kcgg/wlkc_ggb/student/kcggFjxz/c1/n1/'+'d'.repeat(64);
test('Learn multi-segment homework and bulletin downloads match their exact owner and file',()=>{
  for(const [path,spec] of [[assignment,hw],[announcement,notice]]){
    const key=path.split('/').at(-1);
    for(const href of [path,viewer(path,key),viewer(learn+path+'?_csrf=old',key)]){
      assert.deepEqual(api.parseLink(href,spec),{key,href:learn+path});
      assert.equal(api.parseLink(href,{...spec,courseId:'other'}),null);
    }
    for(const href of [viewer(path,'other'),viewer('https://example.com'+path,key),path+'/more',path.replace('/c1/','/c1/../c1/'),path.replace('/c1/','/c1%2Ftest/'),path.replace('/student/','/teacher/')]){
      assert.equal(api.parseLink(href,spec),null);
    }
  }
  assert.equal(api.parseLink(announcement,{...notice,id:'different'}),null);
  assert.equal(api.parseLink(assignment,notice),null);
});
test('Recognize sign-in responses without confusing a normal notice or a permission error with expiry',async()=>{
  for(const r of [new Response('<html><title>登录超时</title></html>'),new Response('<form><input type="password"></form>'),
    Response.json({code:401}),Response.json({result:'error',message:'请先登录网络学堂'}),new Response('',{status:401})]){
    await assert.rejects(api.response(r),e=>e.requiresLogin===true);
  }
  const data={result:'success',msg:'请先登录系统下载习题。'};
  assert.deepEqual(await api.response(Response.json(data)),data);
  await assert.rejects(api.response(new Response('restricted',{status:403})),e=>e.issue==='permission'&&!e.requiresLogin);
  await assert.rejects(api.response(new Response('server',{status:503})),e=>e.issue==='server'&&!e.requiresLogin);
  await assert.rejects(api.response(new Response('<html>other</html>')),e=>e.issue==='format'&&!e.requiresLogin);
});
const dto={nr:'<p>通知正文</p>',fjs_template:[{wjid:'a',wjmc:'报告.docx'},{wjid:'b',wjmc:'分组.pdf'},{wjid:'a',wjmc:'报告.docx'}]};
test('Detail identification is restricted to the two correct sites and fixed routes',()=>{
  assert.equal(api.route(learn,hw),'/f/wlxt/kczy/zy/student/viewCj?wlkcid=c1&xszyid=a1');
  assert.equal(api.route(learn,notice),'/f/wlxt/kcgg/wlkc_ggb/student/beforeViewXs?wlkcid=c1&id=n1');
  assert.equal(api.route(info,news),'/b/info/xxfb_fg/xnzx/template/detail?xxid=x1&preview=');
  for(const [origin,spec] of [[info,hw],[learn,news],['https://example.org',notice],[learn,{...hw,id:'../x'}],[learn,{...hw,courseId:'x&fake=z'}]])assert.throws(()=>api.route(origin,spec));
});
test('Viewer and direct URLs resolve the same file and ignore old page fields',()=>{
  const direct=api.parseLink(link+'&amp;_csrf=expired');
  const wrapped=api.parseLink('/f/wlxt/kc/wj_wjb/student/beforePlay?fileId=f2&downloadUrl='+encodeURIComponent(link));
  assert.deepEqual(direct,{key:'f2',href:learn+link});
  assert.deepEqual(wrapped,direct);
  for(const raw of ['https://other.example'+link,'//evil.org'+link,'javascript:noop()',learn+'/login',learn+'/b/wlxt/kczy/zy/student/tjzy',
    '/f/wlxt/page?downloadUrl='+encodeURIComponent('https://elsewhere.invalid'+link),'https://test@learn.tsinghua.edu.cn'+link,
    'https://learn.tsinghua.edu.cn:8001'+link,link.replace('downloadFile','downloadFileBefore')])assert.equal(api.parseLink(raw),null);
});
test('Only normalized public attachment metadata reaches the app, malformed responses remain errors',()=>{
  assert.deepEqual(api.metadata(api.portalFiles(dto)),[
    {key:'a',name:'报告.docx',size:'',group:'通知附件'},
    {key:'b',name:'分组.pdf',size:'',group:'通知附件'}]);
  assert.deepEqual(api.portalFiles({nr:''}),[]);
  for(const v of [undefined,{}, {fjs_template:'oops'}, {fjs_template:[{wjid:'..'}]}])assert.throws(()=>api.portalFiles(v));
  const file={key:'',name:'课程.pdf',group:'作业附件'};
  assert.equal(api.selected([file,file],file),null);
  assert.equal(api.selected([file],{...file,group:'我的提交'}),null);
});
test('INFO sync and lookup share metadata. Only a fresh matching selection initiates a download',async()=>{
  global.location=new URL(info+'/f/info/gxfw_fg/common/index');
  const clicks=[];
  global.document={querySelector:()=>({content:'test-field'}),documentElement:{innerHTML:''},
    createElement:()=>({style:{},click(){clicks.push([this.href,this.download])},remove(){}}),body:{append(){}}};
  global.fetch=async (url,options)=>{
    const u=new URL(url);
    assert.equal(u.origin,info);assert.equal(options.mode,'same-origin');assert.equal(options.redirect,'error');
    assert.equal(u.searchParams.get('_csrf'),'test-field');
    assert.notEqual(options.method,'POST');
    return Response.json({object:u.pathname.endsWith('/detail')?{xxDto:dto}:u.pathname.endsWith('/more')?{dataList:[{xxid:'x1',bt:'通知'}]}:[]});
  };
  const newsList=await read('info');
  const detail=await read('info','',[],news);
  assert.deepEqual(newsList.notes[0].attachments,detail.attachments);
  assert.equal(detail.attachments.length,2);
  assert.doesNotMatch(JSON.stringify(detail),/test-field|csrf|href|download|tsinghua/);
  const spec={...news,...detail.attachments[1]};
  assert.equal(await action('attachment',{...spec,name:'旧文件.pdf'}),'changed');
  assert.equal(await action('attachment',{...spec,key:'missing'}),'changed');
  assert.deepEqual(clicks,[]);
  assert.equal(await action('attachment',spec),'opening');
  assert.deepEqual(clicks,[[info+'/b/info/wj/download/b?_csrf=test-field','分组.pdf']]);
  global.fetch=async()=>new Response('sign in',{status:401});
  assert.equal(await action('attachment',spec),'login');
  await assert.rejects(read('info','',[],news),e=>e.requiresLogin);
  assert.equal(clicks.length,1);
});
test('Metadata persists across partial sync, clears on empty or changed records, and never crosses terms',()=>{
  const db=C.fresh();
  const term={name:'A'},task={id:'hw:a',title:'题目',courseId:'c',state:'todo'};
  const note={id:'gg:g',title:'公告',courseId:'c',attachmentName:'课件.pdf'};
  const cache={attachments:[{key:'a',name:'课件.pdf'}],attachmentsAt:12};
  const sync=(t,n,semester=term)=>C.merge(db,{term:semester,source:'learn',tasks:[{...task,...t}],notes:[{...note,...n}]});
  sync(cache,cache);sync({},{});
  assert.equal(db.tasks[0].attachmentsAt,12);assert.equal(db.notes[0].attachments.length,1);
  sync({state:'sent'},{attachmentName:'新文件.pdf'});
  assert.equal(db.tasks[0].attachments,undefined);assert.equal(db.notes[0].attachments,undefined);
  sync(cache,cache);sync({attachments:[]},{attachments:[]});
  assert.deepEqual(db.tasks[0].attachments,[]);assert.deepEqual(db.notes[0].attachments,[]);
  sync(cache,cache);sync({},{},{name:'B'});
  assert.equal(db.tasks[0].attachments,undefined);assert.equal(db.notes[0].attachments,undefined);
});
