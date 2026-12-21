'use strict';
const Attachments=(()=>{
  let active=null,sequence=0;
  const illustrations=pictureCache();
  const idOK=s=>typeof s==='string'&&/^[\w.-]{1,128}$/.test(s)&&s!=='.'&&s!=='..';
  function target(entry){
    if(sample)return null;
    const [kind,id,...rest]=entry.id.split(':');
    if(rest.length||!idOK(id))return null;
    if(entry.source==='info'&&kind==='info')return {kind,id};
    if(entry.source==='learn'&&['hw','gg'].includes(kind)&&idOK(entry.courseId))
      return {kind,id,courseId:entry.courseId,hint:kind==='gg'?entry.attachmentName||'':'',
        ...(kind==='hw'?{state:entry.state}:{}),...(entry.hasImages?{images:true}:{})};
    return null;
  }
  function badge(row){
    const count=row.attachments?.length||0;
    return count||row.attachmentName?
      `<span class="clipBadge" title="${count?count+' 个附件':'含附件'}">${icon('clip',14)}${count||''}</span>`:'';
  }
  function stop(){
    $('#pictureViewer')?.remove();
    if(active?.loading)post('cancelAttachments');
    active=null;
  }
  function forget(){
    illustrations.clear();
    if(active){stop();close()}
  }
  function item(){
    if(!active)return;
    const {entry}=active;
    const rows=active.spec.kind==='hw'?db.tasks:db.notes;
    return rows.find(r=>Campus.sameRecord(r,entry));
  }
  function mount(entry){
    const spec=target(entry);
    if(!spec||!$('#attachments'))return;
    active={entry,spec,files:entry.attachments||[],request:String(++sequence)};
    const account=db.sync[entry.source];
    if(account?.signedOut){active.login=true;paint();return}
    active.parts=illustrations.get(db,entry);
    if(!account?.needsLogin&&Array.isArray(entry.attachments)&&entry.detailVersion===(entry.source==='learn'?3:2)&&
      Date.now()-entry.attachmentsAt<300000){
      if(!entry.hasImages||active.parts){paint();return}
    }
    load();
  }
  function load(interactive=false){
    if(!active||active.loading||active.recovering)return;
    const record=item();
    if(!record){active.changed=true;paint();return}
    if(db.sync[active.entry.source]?.signedOut){active.login=true;paint();return}
    // A first read of an older entry can discover pictures. Refreshes can
    // then use the parallel path without closing and reopening the dialog.
    const spec=active.spec=target(record);
    Object.assign(active,{loading:true,failed:false,login:false,issue:'',interactive,request:String(++sequence),
      revision:record.imageRevision,account:db.sync.learn?.studentName,term:db.term?.name});
    paint();
    post(interactive?'attachmentLogin':'attachments',spec.id,{...spec,request:active.request});
  }
  // Use the normal scheduler so there is only ever one sign-in attempt.
  // An interrupted download is never replayed. Re-read its metadata first.
  function recover(){
    const source=active.entry.source;
    if(active.recovered||active.interactive||!options.remember||options.verification||
       ['locked','paused','removal'].includes(options.login)||!SyncPlan.connected(db).includes(source))return false;
    active.recovered=!ongoing||ongoing===source;
    active.recovering=true;
    if(!ongoing)beginSync(true,source);
    if(!ongoing){active.recovering=false;return false}
    paint();return true;
  }
  function afterSchoolSync(stopped){
    if(!active||(!active.recovering&&!active.login))return;
    const waiting=active.recovering;
    active.recovering=false;
    const account=db.sync[active.entry.source];
    if(!account)return;
    if(!waiting&&!active.synced){paint();return}
    active.synced=false;
    if(account.signedOut||!item()){active.changed=true;paint();return}
    if(waiting&&!stopped&&!active.recovered&&!options.verification&&recover())return;
    if(stopped||account.needsLogin||options.verification){active.login=true;paint();return}
    load();
  }
  function synced(source){
    if(active?.login&&source===active.entry.source){
      active.synced=true;
      active.recovered=true;
    }
  }
  function syncing(source){
    if(active?.recovering&&source===active.entry.source)active.recovered=true;
  }
  function learnReady(){
    if(!active?.recovering||active.entry.source!=='learn'||ongoing!=='learn'||
       resetting||options.verification||db.sync.learn?.signedOut||!item())return;
    // Resume only the outstanding read, not a submission or download. The
    // rest of the term can continue to sync after the user sees this item.
    active.recovering=false;
    active.recovered=true;
    load();
  }
  function loginChanged(){
    if(active?.login&&!active.recovering)paint();
  }
  function expired(request){
    if(!active||request!==active.request||!item())return;
    active.login=true;
    if(!recover())paint();
  }
  function receive(result){
    if(!active?.loading||result.request!==active.request)return;
    active.loading=false;
    active.login=result.login;
    const record=item();
    if(!record||db.sync[active.entry.source]?.signedOut){active.changed=true;paint();return}
    if(record.source==='learn'&&(active.account!==db.sync.learn?.studentName||active.term!==db.term?.name||
      (active.revision!==record.imageRevision&&(!result.imageRevision||result.imageRevision!==record.imageRevision)))){
      active.parts=null;active.changed=true;paint();return;
    }
    if(result.login){expired(result.request);return}
    if(!Array.isArray(result.files)){
      active.failed=true;
      active.issue=result.issue;
    }else{
      active.recovered=false;
      active.interactive=false;
      if(result.missingFiles){
        active.failed=true;
        active.issue='format';
        delete record.detailVersion;
      }else{
        active.files=result.files;
        record.attachments=result.files;
        record.attachmentsAt=Date.now();
        record.detailVersion=record.source==='learn'?3:2;
      }
      if(typeof result.text==='string'&&result.text&&(!record.text||record.cachedText||record.fromDetail)){
        record.text=result.text;
        record.fromDetail=true;
        delete record.bodyUnavailable;
        delete record.cachedText;
      }
      if(record.source==='learn'){
        const parts=SchoolPictures.validate(result.parts);
        const broken=parts?.some(p=>p.issue)||(!parts&&record.hasImages);
        if(broken&&active.parts&&!active.parts.some(p=>p.issue)){
          // An interrupted image transfer must not replace the last good copy.
          active.imageStale=true;
          record.attachmentsAt=0;
        }else{
          active.imageStale=false;
          if(parts)record.hasImages=true;
          if(parts&&result.imageRevision)record.imageRevision=result.imageRevision;
          const unchanged=parts&&active.parts&&parts.length===active.parts.length&&parts.every((p,i)=>
            ['text','alt','data','issue'].every(k=>p[k]===active.parts[i][k]));
          if(!unchanged)active.parts=parts||(record.hasImages?[{text:record.text||''},{alt:'',issue:'network'}]:null);
          illustrations.set(db,record,active.parts);
        }
      }
      const account=db.sync[record.source];
      if(account?.needsLogin&&!account.signedOut){
        account.needsLogin=false;
        delete account.error;
        delete account.attempt;
        statusUpdate();
      }
      persist();
      // Update only the matching paperclip, preserving scroll, focus and filters.
      for(const button of document.querySelectorAll('#body [data-a="task"],#body [data-a="note"]')){
        if(button.dataset.v!==record.id)continue;
        const title=button.querySelector('.text strong');
        title?.querySelector('.clipBadge')?.remove();
        title?.insertAdjacentHTML('afterbegin',badge(record));
      }
    }
    paint();
  }
  function download(index){
    if(!active||!item())return notify('内容已更新，请关闭后重新打开。');
    const {spec,files,request}=active;
    const file=files[index];
    if(!file||active.login||active.recovering||db.sync[active.entry.source]?.signedOut)return;
    if(active.loading){
      post('cancelAttachments');
      active.loading=false;
      paint();
    }
    post('downloadAttachment',spec.id,{...spec,request,key:file.key,name:file.name,group:file.group});
  }
  function paint(){
    const box=$('#attachments');
    if(!box||!active)return;
    const {entry,files,loading,login,failed,recovering,changed}=active;
    const body=$('#detailBody'),record=item()||entry;
    if(body){
      const cached=record.cachedText?'<p class="warning">正文沿用上次读取的内容，请在学校页面核对最新要求。</p>':'';
      if(active.parts&&!changed)SchoolPictures.paint(body,active.parts);
      else {
        const pending=record.hasImages&&loading&&!changed;
        const html=record.text?cached+prose(record):files.length||loading||recovering||login||failed||changed?'':'<p>学校未提供文字说明。</p>';
        const content=html+(pending?'<div class="picturePending">'+icon('sync',15)+'正在加载正文图片…</div>':'');
        if(body.proseContent!==content||body.querySelector('.illustrated')){
          body.innerHTML=content;
          body.proseContent=content;
        }
      }
    }
    if(changed){
      box.setAttribute('aria-busy','false');
      box.innerHTML='<small>这条记录已更新，请关闭后重新打开。</small>';return;
    }
    const stale=active.parts?'，当前显示上次读取的内容':files.length?'，下方是上次读取的列表':'';
    const error=({format:'未识别到学堂的附件格式，请核对原页',permission:'学校未授予文件访问权限',
      timeout:'读取超时，请检查网络后重试',server:'学校服务暂时不可用',network:'连接中断，请重试',busy:'请等当前操作结束后重试'})[active.issue]||'未能读取详情，请检查网络后重试';
    const signedOut=db.sync[entry.source]?.signedOut;
    const message=recovering?'正在通过清华统一登录恢复连接…':
      login?(signedOut?'已退出学校登录':loginAdvice()||'学校登录已过期，请重新登录')+stale:failed?error+stale:
      loading?(active.parts||files.length?'正在后台更新…':entry.hasImages?'':entry.source==='learn'?'正在读取正文和附件…':'正在读取附件…'):
      active.imageStale?'图片更新失败，仍显示上次读取的图片':files.length?'':'暂无可下载附件';
    const action=recovering?'':login?((!signedOut?recoveryButton():'')+
      (!signedOut&&options.verification?'':btn(signedOut?'connect':'attachmentLogin','重新登录','attachmentRefresh',entry.source))):
      loading?'':btn('attachmentRefresh',icon('sync',14)+(failed||active.imageStale?'重试':'刷新'),'attachmentRefresh','','刷新正文和附件');
    const hint=entry.attachmentName&&!files.length&&(loading||failed||login);
    const heading=files.length?`<strong>${icon('clip',16)}附件 <span>${files.length}</span></strong>`:'';
    const rows=files.map((file,i)=>{
      const sub=[file.group,file.size].filter(Boolean).join('　·　');
      const button=login||recovering?'':btn('downloadAttachment',icon('down',15)+'下载','fileDownload',i,'下载 '+file.name);
      return `<div class="attachedFile">${CampusTools.fileIcon({title:file.name})}<div class="fileLabel"><strong dir="auto">${esc(file.name)}</strong><small>${esc(sub)}</small></div>${button}</div>`;
    }).join('');
    box.dataset.request=active.request;
    box.setAttribute('aria-busy',String(!!loading||!!recovering));
    box.innerHTML=`<div class="attachmentHead">${heading}<small>${esc(message)}</small>${action}</div>${hint?`<small class="fileHint">${icon('clip',14)}${esc(entry.attachmentName)}</small>`:''}${rows?`<div class="attachedList">${rows}</div>`:''}`;
  }
  return {mount,load,receive,download,stop,forget,badge,target,expired,afterSchoolSync,synced,syncing,loginChanged,learnReady};
})();
