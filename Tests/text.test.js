'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const SchoolText=require('../Web/school-text');
const plain=SchoolText.plain;
const C=require('../Web/model');
const readSchool=require('../Sources/reader');

test('Paragraph text from Learn survives raw, entity-encoded, double-encoded and escaped markup',()=>{
  const expect='第一段。\n\n第二段。';
  for(const text of [
    '<p>第一段。 </p>\n  <p>第二段。 </p>',
    '&lt;p&gt;第一段。 &lt;/p&gt;\n　&lt;p&gt;第二段。 &lt;/p&gt;',
    '&amp;lt;p&amp;gt;第一段。&amp;lt;/p&amp;gt;&amp;lt;p&amp;gt;第二段。&amp;lt;/p&amp;gt;',
    '&#60;P&#62;第一段。&#60;/P&#62;&#x3c;p&#x3e;第二段。&#x3c;/p&#x3e;',
    '\\<p>第一段。\\</p>\\<p>第二段。\\</p>',
    '<P title="一 > 二"><span>第一段。</span></P><p><br></p><p>第二段。&amp;nbsp;</p>',
    '<p>&lt;p&gt;第一段。&lt;/p&gt;<br/>&lt;p&gt;第二段。&lt;/p&gt;</p>'
  ])assert.equal(plain(text),expect,text);
});
test('Line breaks, cells, list markers and common entities stay readable',()=>{
  assert.equal(plain('A<br/>B<BR />C<br><br><br>D'),'A\nB\nC\n\nD');
  assert.equal(plain('<table><tr><td>A</td><td>B</td></tr><tr><th>C</th><th>D</th></tr></table>'),'A\tB\nC\tD');
  assert.equal(plain('<ul><li><p>一</p></li><li><p>二</p></li></ul>'),'• 一\n• 二');
  assert.equal(plain('<ol start="3"><li>甲</li><li>乙</li></ol>'),'3. 甲\n4. 乙');
  assert.equal(plain('1&nbsp;&lt; 2 &amp;&amp; 3 &gt; 0 &#x1f4da;'),'1 < 2 && 3 > 0 📚');
  assert.equal(plain('<p> </p><div><br /></div>'),'');
});
test('Preserve formulas, generic types and explicit HTML lessons as escaped text',()=>{
  for(const line of ['a<b && b>c','x < y > z','vector<int> & vector<T>','#include <iostream>','a<b>c'])assert.equal(plain(line),line);
  assert.equal(plain('<p>用 <code>&lt;p&gt;示例&lt;/p&gt;</code> 作答</p>'),'用 <p>示例</p> 作答');
  assert.equal(plain('<pre><code>if(a&lt;b) {\n  run();\n}</code></pre>'),'if(a<b) {\n  run();\n}');
  assert.equal(plain('x'.repeat(50000)).length,32000);
});
test('Discard invisible content and markup while retaining image alt text',()=>{
  const text='<style>.box{}</style>说明<!-- note -->&lt;script&gt;alert(1)&lt;/script&gt;<iframe src="x">ignored</iframe><img src="x" alt="示意图" onerror="bad()">';
  assert.equal(plain(text),'说明示意图');
});
test('Old campus-only cache repair is stable across reloads and leaves personal text and links untouched',()=>{
  const db=C.fresh();
  const old='&lt;p&gt;段一&lt;/p&gt; <p>段二</p>';
  const href='https://learn.tsinghua.edu.cn/f/wlxt/example?x=a&y=b';
  for(const [key,source] of [['tasks','learn'],['notes','info'],['activities','learn'],['files','learn']]){
    db[key]=[{source,id:'x',title:'<b>标题</b>',text:old,href}];
  }
  for(const source of ['file','local'])db.tasks.push({source,id:source,title:'<p>标题</p>',text:old});
  db.tasks.push({source:'learn',id:'code',text:'<code>&lt;p&gt;练习&lt;/p&gt;</code>'});
  db.sync={learn:{time:12,needsLogin:true}};db.marks={x:{star:true}};
  const cleaned=C.restore(db);
  for(const key of ['tasks','notes','activities','files']){
    assert.deepEqual(cleaned[key][0],{source:key==='notes'?'info':'learn',id:'x',title:'标题',text:'段一\n\n段二',href});
  }
  for(const item of cleaned.tasks.slice(1,3)){assert.equal(item.text,old);assert.equal(item.title,'<p>标题</p>')}
  assert.equal(cleaned.tasks.at(-1).text,'<p>练习</p>');
  assert.deepEqual(C.restore(JSON.parse(JSON.stringify(cleaned))),cleaned);
  assert.ok(cleaned.sync.learn.needsLogin&&cleaned.marks.x.star);
});
test('Offline detail does not erase an unchanged description or re-use a different assignment',()=>{
  const db=C.fresh(),row={id:'hw:1',title:'作业',courseId:'math',state:'todo',due:1234};
  const update=item=>C.merge(db,{source:'learn',term:{name:'t'},tasks:[item]});
  update({...row,text:'&lt;p&gt;内容&lt;/p&gt;'});
  update({...row,text:'',bodyUnavailable:true});
  assert.equal(db.tasks[0].text,'内容');assert.equal(db.tasks[0].cachedText,true);
  update({...row,text:''});assert.equal(db.tasks[0].text,'');
  update({...row,text:'过期要求'});
  update({...row,title:'新版作业',bodyUnavailable:true,text:''});assert.equal(db.tasks[0].text,'');
});
test('End-to-end mock read, including a Base64 announcement, preserves sanitized text on merge',async()=>{
  global.location=new URL('https://learn.tsinghua.edu.cn/f/wlxt/index/course/student/');
  global.document={querySelector:()=>({content:'example'})};
  const list=aaData=>({result:'success',object:{aaData}});
  const html='&amp;lt;p&amp;gt;段一&amp;lt;/p&amp;gt;&lt;p&gt;段二&lt;/p&gt;';
  global.fetch=async(input,options)=>{
    const path=new URL(input).pathname.split('/').at(-1);
    const data={
      getCurrentAndNextSemester:{result:{id:'semester'}},
      zh:{message:'success',resultList:[{kcm:'课程',wlkcid:'c'}]},
      zyListWj:list([{xszyid:'x',zyid:'a',bt:'作业',jzsj:'2099-01-01 09:00'}]),
      zyListYjwg:list([]),zyListYpg:list([]),detail:options.method==='POST'?{result:'success',msg:html}:[],
      kjxxbByWlkcidAndSizeForStudent:{object:[]},kctlList:{object:[]},kcdyList:{object:[]},pageListWks:list([]),
      pageListXsbyWgq:list([{ggid:1,bt:'公告',ggnr:Buffer.from(html).toString('base64')}])
    }[path];
    return Response.json(data);
  };
  const snapshot=await readSchool('learn');
  assert.equal(snapshot.warning,'');assert.equal(snapshot.tasks[0].text,'段一\n\n段二');
  assert.equal(C.merge(C.fresh(),snapshot).notes[0].text,'段一\n\n段二');
});
