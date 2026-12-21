'use strict';
// Convert campus rich text to plain text. Never use this as an HTML sanitizer:
// the local views still HTML-escape every output string. No school fragment is mounted.
const SchoolText=(()=>{
  const version=1;
  const named={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ensp:' ',emsp:'　',thinsp:' ',
    ndash:'–',mdash:'—',hellip:'…',middot:'·',bull:'•',copy:'©',times:'×',divide:'÷',
    le:'≤',ge:'≥',ne:'≠',ldquo:'“',rdquo:'”',lsquo:'‘',rsquo:'’',NewLine:'\n',Tab:'\t'};
  function entity(full,id){
    if(id[0]==='#'){
      const hex=id[1].toLowerCase()==='x';
      const n=parseInt(id.slice(hex?2:1),hex?16:10);
      if(n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff))return String.fromCodePoint(n);
      return full;
    }
    if(Object.hasOwn(named,id))return named[id];
    if(/^(amp|lt|gt|quot|nbsp)$/i.test(id))return named[id.toLowerCase()];
    // Only an individual named reference can enter the detached decoder.
    if(typeof document!=='undefined'){
      const decoder=document.createElement('template');
      decoder.innerHTML=full;
      return decoder.content.textContent;
    }
    return full;
  }
  function decode(s){
    for(let i=0;i<4&&s.includes('&');i++){
      const next=s.replace(/&(#[0-9]{1,8}|#[xX][\da-fA-F]{1,8}|[a-zA-Z][a-zA-Z\d]{1,32});/g,entity);
      if(next===s)break;
      s=next;
    }
    return s;
  }
  const blocks=new Set('article aside blockquote caption dd div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr main nav p section table tbody tfoot thead tr'.split(' '));
  const inline=new Set('a abbr acronym b bdi bdo big body button center cite del em font html i input ins label mark o:p picture q s small source span strike strong sub sup time tt u wbr'.split(' '));
  const hidden=new Set('script style head iframe object embed template noscript svg canvas audio video link meta'.split(' '));
  function plain(input){
    let s=String(input??'').replace(/\r\n?/g,'\n');
    s=decode(s).replace(/\u00a0/g,' ').replace(/[\u200b\ufeff]/g,'');
    if(!s.includes('<'))return s.trim().slice(0,32000);
    // Match only known formatting tokens, including quoted attributes. A bare
    // comparison such as a<b && b>c or a generic like vector<int> stays text.
    const tag=/<!--[\s\S]*?-->|\\?<(\/?)([a-zA-Z][\w:-]*)(?=[\s/>])((?:[^<>"']|"[^"]*"|'[^']*')*)>/g;
    const lists=[],parts=[];
    let cursor=0,skip='',literal='',pending=0,prefix='';
    const paired=new Set([...s.matchAll(/<\/([a-z])\s*>/ig)].map(m=>m[1].toLowerCase()));
    function add(text){
      if(!text||skip)return;
      if(pending||prefix){
        if(literal==='pre')text=text.replace(/^\n/,'');
        else text=text.replace(/^\s+/,'');
        if(!text)return;
        parts.push('\n'.repeat(pending));pending=0;
      }
      if(prefix){parts.push(prefix);prefix=''}
      parts.push(text);
    }
    function line(n=1){pending=Math.max(pending,n)}
    for(const match of s.matchAll(tag)){
      const [token,closing,raw,attrs]=match;
      add(s.slice(cursor,match.index));
      cursor=match.index+token.length;
      if(!raw)continue;
      const name=raw.toLowerCase();
      if(skip){if(closing&&name===skip)skip='';continue}
      if(literal){
        if(closing&&name===literal){if(name==='pre')line();literal=''}
        else if(name==='br')line();
        else if(literal!=='pre'||name!=='code')add(token);
        continue;
      }
      if(attrs&&/^\s*[&+*=|!]/.test(attrs)){add(token);continue}
      if(!closing&&name.length===1&&name!=='p'&&!paired.has(name)&&!attrs){add(token);continue}
      if(hidden.has(name)){
        if(!closing&&!/\/\s*$/.test(attrs)&&!['meta','link','embed'].includes(name))skip=name;
      }else if(name==='pre'||name==='code'||name==='kbd'||name==='samp'){
        if(name==='pre')line();
        if(!closing)literal=name;
      }else if(name==='br'){pending=Math.min(2,pending+1)}
      else if(blocks.has(name)){line(name==='p'&&!lists.length?2:1)}
      else if(name==='ol'||name==='ul'){
        line();
        if(closing)lists.pop();
        else lists.push(name==='ol'?Number(attrs.match(/\bstart\s*=\s*["']?(\d+)/i)?.[1]||1):null);
      }else if(name==='li'){
        line();
        prefix='';
        if(!closing){
          const number=lists.at(-1);
          prefix=number==null?'• ':number+'. ';
          if(number!=null)lists[lists.length-1]=number+1;
        }
      }else if(name==='td'||name==='th'){
        if(closing)add('\t');
      }else if(name==='img'){
        const alt=attrs.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
        if(alt)add(alt[1]||alt[2]);
      }else if(!inline.has(name))add(token);
    }
    add(s.slice(cursor));
    return parts.join('').replace(/[ \t　]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim().slice(0,32000);
  }
  function studentName(value){
    if(typeof value!=='string')return '';
    const name=value.normalize('NFC').replace(/\s+/g,' ').trim();
    if(!/^\p{L}[\p{L}\p{M} .·・’'\-]{0,79}$/u.test(name))return '';
    if(/^(登录|退出登录|学生|同学|个人中心|用户|姓名|未登录|设置|login|sign in|student|undefined|null)$/i.test(name))return '';
    return name;
  }
  return {plain,version,studentName,decode};
})();
if(typeof module!=='undefined')module.exports=SchoolText;
