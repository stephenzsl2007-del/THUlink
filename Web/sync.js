'use strict';
const SyncPlan=(()=>{
  const C=typeof Campus==='undefined'?require('./model'):Campus;
  const keys=['learn','info','seats','rooms','registrar'];
  const library=k=>k==='seats'||k==='rooms';
  // Explicit opt-in. An older installation with just a seat import must
  // never silently expand the scope of saved sign-in.
  function enroll(db,selected=keys){
    for(const k of keys.filter(k=>selected.includes(k))){
      const old=db.sync[k];
      db.sync[k]={...(k==='registrar'?{learnCalendar:true,vpn:false}:{}),...old,
        signedOut:false,unified:true};
    }
  }
  const connected=db=>keys.filter(k=>db.sync[k]&&!db.sync[k].signedOut);
  const school=k=>['learn','info','registrar'].includes(k);
  // A blocked password submission does not prevent ordinary read-only SSO.
  const recoverable=(key,login,sync)=> (school(key)||library(key)&&sync?.unified)&&['enabled','paused','locked'].includes(login);
  const active=(db,login)=>connected(db).filter(k=>!db.sync[k].needsLogin||recoverable(k,login,db.sync[k]));
  const lastRun=x=>Math.max(x.time||0,x.attempt||0);
  function calendar(db,now){
    const saved=db.sync.registrar.requestedRanges;
    const d=C.date(now);
    // Refresh the last selected range while it still covers an upcoming date.
    if(saved?.length && saved.length<=10 && saved.at(-1)[1]>=d)return saved;
    let a=db.term?.start,b=db.term?.end;
    if(!a||!b||a>d||b<d||C.at(b)-C.at(a)>=210*C.day){
      a=C.add(C.monday(d),-14);
      b=C.add(a,125);
    }
    const result=[];
    for(let from=a;from<=b;from=C.add(from,21)){
      const end=C.add(from,20);
      result.push([from,end>b?b:end]);
    }
    return result;
  }
  function due(db,minutes,forced=false,now=Date.now(),login='off'){
    if(!minutes&&!forced)return [];
    return (forced?connected(db):active(db,login)).filter(k=>forced||now-lastRun(db.sync[k])>=minutes*60000)
      .map(source=>source==='registrar'?{source,vpn:db.sync[source].vpn??true,role:db.role,ranges:calendar(db,now),...(db.sync[source].learnCalendar?{learnCalendar:true}:{})}:library(source)&&db.sync[source].unified?{source,unified:true}:{source});
  }
  function next(db,minutes,login='off'){
    const sources=active(db,login);
    return minutes&&sources.length?Math.min(...sources.map(k=>lastRun(db.sync[k])+minutes*60000)):null;
  }
  function failed(db,k,login,now=Date.now()){
    if(!connected(db).includes(k))return;
    Object.assign(db.sync[k],{needsLogin:login,attempt:now,error:login?'需要重新登录。':'上次尝试未成功，保留已有数据。'});
  }
  function logout(db){
    if(db.sync.learn)delete db.sync.learn.studentName;
    for(const k of connected(db)){
      Object.assign(db.sync[k],{signedOut:true,needsLogin:false,error:'已退出登录。重新连接后恢复同步。'});
    }
  }
  return {connected,active,due,next,failed,logout,school,recoverable,keys,library,enroll};
})();
if(typeof module!=='undefined')module.exports=SyncPlan;
