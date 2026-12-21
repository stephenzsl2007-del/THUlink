import Cocoa
import WebKit

#if DEBUG
  @MainActor extension Application {
    func verifyServicePages() {
      Task { @MainActor in
        var failed = [String]()
        let keys = [
          "room", "sport", "entry", "loans", "email", "net", "cloud", "office", "card", "branch-35",
        ]
        for key in keys {
          guard let service = CampusService.service(key) else { exit(35) }
          let sheet = Portal(
            "service", role: "", vpn: false, ranges: [], detail: service.link,
            store: .nonPersistent(), service: service)
          for _ in 0..<44 {
            try? await Task.sleep(nanoseconds: 400_000_000)
            if !sheet.web.isLoading && (sheet.web.url != nil || sheet.hint.textColor == .systemRed)
            {
              break
            }
          }
          try? await Task.sleep(nanoseconds: 800_000_000)
          let result =
            (try? await sheet.web.evaluateJavaScript("document.body?.innerText?.trim().length || 0"))
            as? Int ?? 0
          let host = sheet.web.url?.host ?? "-"
          let title = sheet.web.title ?? ""
          let loaded =
            host != "-" && sheet.hint.textColor != .systemRed && (!title.isEmpty || result > 0)
            && !title.contains("404")
          print("Public service entry", key, host, String(title.prefix(38)), result, loaded)
          if !loaded { failed.append(key) }
          sheet.closePage()
        }
        print("Unconfirmed service entry points:", failed)
        exit(failed.isEmpty ? 0 : 36)
      }
    }
    func measureLibrary() {
      Task { @MainActor in
        do {
          var since = ProcessInfo.processInfo.systemUptime
          @MainActor func step(_ label: String) {
            let now = ProcessInfo.processInfo.systemUptime
            print(
              label, "seconds", String(format: "%.4f", now - since), "total requests",
              library.requests)
            since = now
          }
          let counts = try await library.overview()
          step("overview")
          guard (counts["counts"] as? [[String: Any]])?.count == 6 else { exit(81) }
          let floors = try await library.areas("35", tomorrow: false, floor: "")
          step("floors")
          guard let floor = (floors["floors"] as? [[String: String]])?.first?["id"] else {
            exit(82)
          }
          let result = try await library.areas("35", tomorrow: false, floor: floor)
          step("sections")
          guard let areas = result["sections"] as? [[String: Any]],
            let id = areas.first?["id"] as? String, let date = result["date"] as? String
          else { exit(83) }
          let spaces = try await library.spaces(id, date: date, tomorrow: false)
          step("seat numbers")
          let available = (spaces["spots"] as? [String])?.count ?? -1
          print(
            "6 libraries, floor", floor, "areas", areas.count, "seat count", available, "closed",
            spaces["closed"] as? Bool ?? false)
          guard available >= 0, library.requests <= 5 else { exit(84) }
          let count = library.requests
          _ = try await library.areas("35", tomorrow: false, floor: "")
          _ = try await library.areas("35", tomorrow: false, floor: floor)
          _ = try await library.spaces(id, date: date, tomorrow: false)
          step("repeat selection")
          guard count == library.requests else { exit(85) }
          do {
            _ = try await library.areas("35", tomorrow: false, floor: "99999999")
            exit(86)
          } catch {}
          do {
            _ = try await library.spaces("1/../2", date: date, tomorrow: false)
            exit(87)
          } catch {}
          guard count == library.requests else { exit(88) }
          _ = try await library.areas("35", tomorrow: false, floor: floor, force: true)
          step("manual refresh")
          guard library.requests == count + 1 else { exit(89) }
          exit(0)
        } catch {
          print("Library check failed", error, "at request", library.requests)
          exit(80)
        }
      }
    }
    func verifyPublicLibrary() {
      Task { @MainActor in
        let services = CampusService.all
        guard Set(services.map(\.key)).count == services.count,
          services.allSatisfy({ Portal.isSchool($0.link) }),
          CampusService.service("branch-35") != nil,
          CampusService.service("branch-35/../other") == nil
        else { exit(38) }
        print("Service routing OK", services.count)
        var choice = ""
        var area = ""
        for (kind, branch) in [
          ("capacity", ""), ("capacity", "35"), ("capacity", "35"), ("spaces", ""), ("seats", ""),
        ] {
          if kind == "spaces" && area.isEmpty {
            print("No available section selected")
            continue
          }
          let started = ProcessInfo.processInfo.systemUptime
          let view = Portal(
            kind, role: kind == "spaces" ? area : branch, vpn: false, ranges: [["today", choice]],
            detail: kind != "seats" ? URL(string: CampusService.seatHome) : nil,
            store: .nonPersistent(), automatic: true)
          let ok: Bool = await withCheckedContinuation { continuation in
            view.startRefresh { response, login in
              if kind == "spaces" {
                if let response,
                  let obj = (try? JSONSerialization.jsonObject(with: Data(response.utf8)))
                    as? [String: Any],
                  let available = obj["spots"] as? [String]
                {
                  print(
                    "Current section available seats", available.count, "outside booking hours",
                    obj["closed"] as? Bool ?? false)
                  continuation.resume(returning: true)
                } else {
                  print("Seat list unavailable")
                  continuation.resume(returning: false)
                }
                return
              }
              if kind == "seats" {
                print("Signed-out record check", login, view.web.url?.path ?? "")
                continuation.resume(returning: login && response == nil)
                return
              }
              if let text = response,
                let object = (try? JSONSerialization.jsonObject(with: Data(text.utf8)))
                  as? [String: Any],
                let counts = object["counts"] as? [[String: Any]]
              {
                let floors = object["floors"] as? [[String: Any]] ?? []
                let sections = object["sections"] as? [[String: Any]] ?? []
                print(
                  "Public library counts", counts.count, "at", view.web.url?.host ?? "-", "area",
                  branch, "floors", floors.count, "selected", choice, "sections", sections.count)
                if let first = sections.first(where: { ($0["free"] as? Int ?? 0) > 0 })
                  ?? sections.first
                {
                  area = first["id"] as? String ?? ""
                }
                if !branch.isEmpty && choice.isEmpty {
                  guard let first = floors.first?["id"] as? String else {
                    continuation.resume(returning: false)
                    return
                  }
                  choice = first
                }
                continuation.resume(returning: counts.count == 6)
              } else {
                print(
                  "No live capacity data", view.web.url?.host ?? "-", view.web.url?.path ?? "-",
                  view.web.title ?? "-", branch)
                continuation.resume(returning: false)
              }
            }
          }
          print("Legacy seconds", kind, branch, ProcessInfo.processInfo.systemUptime - started)
          if !ok { exit(39) }
        }
        exit(0)
      }
    }
    func verifyFiles() {
      Task { @MainActor in
        do {
          try await checkDirectFlows()
          let sample: [String: Any] = [
            "courseId": "sample1", "title": "模拟实验报告", "course": "示例课程", "value": "h123",
            "quick": true,
          ]
          guard let item = SchoolItem("homework", body: sample), item.matchesForm(item.destination),
            !item.matchesForm(URL(string: item.destination.absoluteString + "&xszyid=other")),
            !item.matchesForm(
              URL(
                string: item.destination.absoluteString.replacingOccurrences(
                  of: "h123", with: "h999"))),
            !item.matchesForm(URL(string: "https://example.org/")),
            !Portal.isSchool(URL(string: "https://tsinghua.edu.cn.example.org/")!),
            !FileTransfer.validResponse(
              HTTPURLResponse(
                url: URL(string: "https://learn.tsinghua.edu.cn/f/login")!, statusCode: 200,
                httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "text/html"])!),
            FileTransfer.safeName("../a/b").contains("/") == false
          else { exit(40) }
          let sheet = Portal(
            "homework", role: "", vpn: false, ranges: [], detail: item.destination,
            store: .nonPersistent(), item: item)
          self.portal = sheet
          self.window.orderBack(nil)
          self.window.beginSheet(sheet.window, completionHandler: nil)
          // Local synthetic page. Network requests from the test document are prohibited.
          sheet.web.loadHTMLString(
            "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'\"><h2>Sample form</h2>",
            baseURL: item.destination)
          try await Task.sleep(nanoseconds: 1_200_000_000)
          print("Synthetic page", sheet.web.url?.host ?? "-", sheet.read.isEnabled)
          guard sheet.read.isEnabled else { exit(41) }
          guard let hallScript = HallSession.script else { exit(120) }
          for service in CampusService.all where service.canQuery && service.key != "academic" {
            guard let route = service.vpnEntry("bks"), Portal.isSchool(route),
              route.host == "webvpn.tsinghua.edu.cn" else { exit(122) }
          }
          let hallTest = hallScript + #"""
            const document=window.document.implementation.createHTMLDocument('Mock');
            let location=new URL('https://zhjw.cic.tsinghua.edu.cn/portal3rd.do');
            const ensure=(ok,msg)=>{if(!ok)throw Error(msg)};
            const fetch=async(dest,opts)=>{
              const u=new URL(dest);
              ensure(u.origin===location.origin&&opts.redirect==='error'&&opts.mode==='same-origin'&&
                opts.credentials==='same-origin'&&opts.cache==='no-store','request policy');
              if(u.pathname==='/pk.classroomctrl.do'){
                ensure(u.search.includes('classroom=%C1%F9%BD%CC&weeknumber=7'),'encoding');
                const flags=['','onteaching colBound','onexam','onborrowed','ondisabled','future'];
                const cells=Array.from({length:42},(_,i)=>'<td class="'+flags[i%6]+'"></td>').join('');
                return new Response('<select id="weeknumber"><option value="7" selected>第七周</option></select>'+
                  '<table><tr>'+Array.from({length:7},(_,i)=>'<td colspan="6">周 ('+(i+1)+'.10)</td>').join('')+
                  '</tr></table><div id="scrollContent"><table><tbody><tr><td>A102</td>'+cells+'</tr></tbody></table></div>');
              }
              if(u.pathname==='/tyjx.tyjx_tc_xscjb.do')return Response.json({success:true,zf:0,private:'secret'});
              if(u.pathname==='/invoiceSys/getList.do'&&opts.body.get('page')==='2')
                return Response.json({data:[{financial_item_name:'Test',inv_amount:5,cust_email:'secret'}],count:21});
              if(u.pathname==='/jwc/dfasdf/xggg.htm')return new Response('<a href="/jwc/info/2/3.htm">公告</a>');
              throw Error('unexpected request');
            };
            document.body.innerHTML='<table cellspacing="1"><tr><th>课程名</th></tr><tr><td>C1</td><td>test</td><td>3</td><td>A</td><td>4</td><td>秋季</td></tr></table>';
            document.querySelector('th').textContent='课程号';
            const a=await readServicePage('transcript','bks','list');
            ensure(a.rows[0].point==='4'&&a.rows[0].term==='秋季','bks');
            document.body.innerHTML='<table cellspacing="1"><tr><td>C1</td><td>研究</td><td>2</td><td>other</td><td>B</td><td>3</td><td>春季</td></tr></table>';
            const b=await readServicePage('transcript','yjs','list');
            ensure(b.rows[0].grade==='B'&&b.rows[0].point==='3','yjs');
            document.body.innerHTML='<a href="/pk.classroomctrl.do?m=qyClassroomState&classroom=%C1%F9%BD%CC&weeknumber=6">六教</a>'+
              '<a href="https://other.invalid/pk.classroomctrl.do?m=qyClassroomState&classroom=z&weeknumber=5">外站</a>';
            const list=await readServicePage('classrooms','bks','list');
            ensure(list.buildings.length===1&&list.buildings[0].week===6,'scope');
            const grid=await readServicePage('classrooms','bks','building',{index:0,week:7});
            ensure(grid.dates.length===7&&grid.rows[0].states.slice(0,6).join('')==='空课考借停未知','classroom status');
            const bad=await readServicePage('classrooms','bks','building',{index:1,week:7});
            ensure(bad.issue==='expired','stale building');
            document.title='资源∷教室使用情况查询';
            document.body.innerHTML='<form action="/pk.classroomctrl.do"><select><option>第7周</option><option>第8周</option></select>'+
              '<input type="button" value="查 询"></form><div id="result"></div>';
            let reads=0;
            document.querySelector('input').onclick=()=>{
              ++reads;
              document.querySelector('#result').innerHTML='<table><tr>'+
                Array.from({length:7},(_,i)=>'<td colspan="6">周('+(i+1)+'.10)</td>').join('')+
                '</tr><tr><td>教室节次</td>'+'<td>1</td>'.repeat(42)+'</tr><tr><td><a title="查看地图">六教</a>A103</td>'+
                '<td title="已约"></td><td title="有课"></td><td title="未知"></td>'+'<td title="空闲"></td>'.repeat(39)+'</tr></table>';
            };
            ensure((await readServicePage('classrooms','bks','list',{searched:1})).issue==='classTable'&&!reads,'search loop');
            const whole=await readServicePage('classrooms','bks','list');
            ensure(whole.wholeWeek&&whole.rows.length===1&&whole.rows[0].building==='六教'&&
              whole.rows[0].states.slice(0,4).join('')==='已约课未知空'&&whole.week===7&&reads===1,'weekly form');
            ensure((await readServicePage('classrooms','bks','building',{week:8})).week===8&&reads===2,'week change');
            ensure((await readServicePage('classrooms','bks','building',{week:8,reload:1})).week===8&&reads===3,'manual refresh');
            ensure((await readServicePage('classrooms','bks','list',{week:7})).week===7&&reads===4,'requested week on new view');
            document.body.innerHTML='';
            const fitness=await readServicePage('fitness','bks','list');
            ensure(fitness.rows[0].value==='0'&&!JSON.stringify(fitness).includes('secret'),'fitness');
            location=new URL('https://invoice.tsinghua.edu.cn/invoiceSys/');
            const invoices=await readServicePage('invoice','bks','page',{page:2});
            ensure(invoices.rows[0].name==='Test'&&!JSON.stringify(invoices).includes('secret'),'invoice');
            location=new URL('https://jxpg.tsinghua.edu.cn/jxpg/f/jxpg/wj/xs/pgkcList');
            document.body.innerHTML='<table><tr><td>1</td><td>2</td><td>Example</td><td>3</td><td>否</td><td>'+
              '<a onclick="loadBody(\'/jxpg/f/jxpg/wj/xs/form?id=demo\')">查看</a></td></tr></table>';
            const e=await readServicePage('evaluation','bks','list');
            ensure(!e.rows[0].complete&&e.rows[0].index===0&&!JSON.stringify(e).includes('demo'),'evaluation');
            document.querySelector('a').setAttribute('onclick',"loadBody('https://other.invalid/jxpg/f/jxpg/wj/xs/form')");
            ensure((await readServicePage('evaluation','bks','list')).rows[0].index===-1,'offsite form');
            document.body.textContent='对不起，现在不是填写问卷时间';
            ensure((await readServicePage('evaluation','bks','list')).closed,'closed form');
            location=new URL('https://www.tsinghua.edu.cn/jwc/dfasdf/ywbl.htm');
            document.body.innerHTML='<a href="../info/1/3.htm">办事</a><a href="//other.invalid/jwc/info/1/4.htm">外站</a>';
            const guides=await readServicePage('academic','bks','list');
            ensure(guides.rows.length===2&&guides.rows[1].type==='教务公告','academic office');
            document.body.innerHTML='<input type="password">';
            ensure((await readServicePage('academic','bks','list')).issue==='login','login');
            return 'passed';
            """#
          let hallResult = try await sheet.web.callAsyncJavaScript(
            hallTest, arguments: [:], in: nil, contentWorld: .defaultClient)
          guard hallResult as? String == "passed" else { exit(121) }
          print("Hall queries: two report roles, classrooms, evaluations, fitness, invoices, guides and login OK")
          // Exercise the exact isolated-world submission code against a synthetic
          // transport in a document with default-src 'none'. No server is contacted.
          guard let script = Portal.actionSource else { exit(50) }
          let mock =
            script + """
              let writes=0;
              const fetch=async(url,options)=>{
                if(new URL(url).pathname.endsWith('/zyListWj'))return Response.json({result:'success',object:{aaData:[{
                  xszyid:'h123',wlkcid:'sample1',bt:'模拟实验报告',zytjfs:2,zywcfs:1,jzsj:'2099-12-31 23:59'
                }]}});
                const file=options.body.get('fileupload');
                if(!new URL(url).pathname.endsWith('/tjzy')||file.size!==1||file.name!=='测试.txt'||await file.text()!=='x')throw Error('wrong form');
                writes++;
                return Response.json({result:'success'});
              };
              const meta=document.createElement('meta');
              meta.name='_csrf';meta.content='test-only';document.head.append(meta);
              const result=await schoolAction('submit',item);
              return result+'-'+writes;
              """
          let args: [String: Any] = [
            "assignment": item.id, "courseId": item.courseId, "title": item.title, "reviewed": true,
            "answer": "正文", "name": "测试.txt", "size": 1, "file": "eA==",
          ]
          let state = try await sheet.web.callAsyncJavaScript(
            mock, arguments: ["item": args], in: nil, contentWorld: .defaultClient)
          guard state as? String == "sent-1" else {
            print("Isolated submit simulation failed", state ?? "-")
            exit(51)
          }
          print("Isolated WebKit mock upload with Unicode filename OK")
          // Synthetic detail pages run through the exact bundled reader. The CSP
          // forbids requests outside the test, including embedded page assets.
          guard let readerURL = Bundle.main.url(forResource: "reader", withExtension: "js")
          else { exit(53) }
          let reader = try String(contentsOf: readerURL, encoding: .utf8)
          let fixtures = """
            const hw={kind:'hw',courseId:'sample1',id:'h123'};
            const gg={kind:'gg',courseId:'sample1',id:'n123',hint:'公告说明.pdf'};
            const direct='/b/wlxt/kczy/zy/student/downloadFile?wjid=';
            const viewer=(id,path)=>'/f/wlxt/kc/wj_wjb/student/openNewWindow?fileId='+id+'&mk=kind&sfgk=0&downloadUrl='+encodeURIComponent(path);
            const pdf='/b/wlxt/kczy/zy/student/downloadFile/sample1/a';
            const bulletin='/b/wlxt/kcgg/wlkc_ggb/student/kcggFjxz/sample1/n123/first';
            const preview=viewer('a',pdf+'?_csrf=old');
            const block=html=>'<div class="list fujian clearfix"><div class="fl">'+html+'</div></div>';
            const homework='<div class="boxbox">'+
              block('<div class="ftitle"><a href="'+preview+'">题目 &amp; 要求.pdf</a></div>'+
              '<a href="'+pdf+'">下载</a><span class="color-gray">23 KB</span>')+
              block('<a href="'+direct+'ans">答案.zip</a>')+
              block('<a href="'+direct+'mine">报告.docx</a>')+
              block('<a href="'+direct+'cor">批改.pdf</a><a href="'+direct+'more">参考.xlsx</a>')+'</div>';
            const notice='<div class="ggnr">课程说明</div><div id="attachment"><div class="fl"><a class="ml-10" href="'+viewer('first',bulletin)+'">下载</a>'+
              '<span class="color999">10 KB</span></div><a class="ml-10" href="'+direct+'two">日历.ics</a>'+
              '<a href="https://other.invalid/b/wlxt/kczy/zy/student/downloadFile?wjid=no">不可信来源</a></div>';
            let calls=0;
            const fetch=async(url,opts)=>{
              const u=new URL(url);
              if(u.origin!==location.origin||u.searchParams.get('wlkcid')!=='sample1'||u.searchParams.get('_csrf')!=='test-only'||
                 opts.mode!=='same-origin'||opts.redirect!=='error'||opts.method==='POST')throw Error('bad attachment query');
              calls++;
              if(u.pathname.endsWith('/viewCj')&&u.searchParams.get('xszyid')==='h123')return new Response(homework);
              if(u.pathname.endsWith('/beforeViewXs')&&u.searchParams.get('id')==='n123')return new Response(notice);
              throw Error('unrecognized attachment route');
            };
            """
          let verify =
            reader + "\n" + fixtures + """
              const a=await readSchool('learn','',[],hw);
              const b=await readSchool('learn','',[],gg);
              const items=a.attachments,docs=b.attachments;
              if(calls!==2||items.length!==5||docs.length!==2||items[0].name!=='题目 & 要求.pdf'||items[0].size!=='23 KB'||
                 items[2].group!=='我的提交'||items[4].group!=='批改附件'||docs[0].name!==gg.hint||docs[1].name!=='日历.ics'||
                 /href|csrf|download|tsinghua/.test(JSON.stringify([a,b])))return 'wrong metadata';
              const embedded=SchoolAttachments.learnFiles('<div class="list calendar"><div class="c55"><a href="'+direct+'embedded">补充材料.pdf</a><a href="https://example.org/">普通链接</a></div></div>',hw);
              const portal=SchoolAttachments.portalFiles({nr:'<a href="/b/info/wj/download/one?_csrf=old">信息门户附件.pdf</a><a href="https://other.invalid/b/info/wj/download/two">其他</a>'});
              if(embedded.length!==1||embedded[0].group!=='正文附件'||portal.length!==1||portal[0].key!=='one'||portal[0].href.includes('old'))return 'bad inline files';
              if(SchoolAttachments.learnFiles('<div class="boxbox"></div>',hw).length!==0)return 'not empty';
              const only='<div class="list calendar"><div class="c55"></div></div>'+block('<a href="'+preview+'">练习.pdf</a>');
              if(SchoolAttachments.learnFiles(only,hw)[0]?.key!=='a')return 'empty description suppressed file';
              const details=await SchoolAttachments.detail(location.origin,{...hw,state:'todo'},async path=>
                path.includes('/tijiao?')?'<div class="zy-content"><p>说明</p></div>'+only.replace('calendar','old'):'<div>暂未开放成绩</div>');
              if(details.body!=='<p>说明</p>'||details.files.length!==1)return 'pending read fallback';
              const single=SchoolAttachments.learnFiles('<div><a href="'+viewer('first',bulletin)+'">公告说明.pdf</a></div>',gg);
              if(single.length!==1||single[0].group!=='公告附件')return 'no attachment wrapper';
              try{SchoolAttachments.learnFiles('<input type="password">',hw);return 'missed login'}catch(e){if(!e.requiresLogin)throw e}
              return 'ok';
              """
          let parsed = try await sheet.web.callAsyncJavaScript(
            verify, arguments: [:], in: nil, contentWorld: .defaultClient)
          guard parsed as? String == "ok" else {
            print("Attachment list test failed", parsed ?? "-")
            exit(54)
          }
          print(
            "Isolated WebKit homework / notice extraction, deduplication, roles, login and metadata OK"
          )
          let pictureTest = reader + """

            const photo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
            const gif='<img src="'+photo+'" alt="顺序表" onerror="alert(1)">';
            const sample='<p>第一段</p>'+gif+'<p>第二段</p><img src="/b/wlxt/common/downloadFiles?wjid=file1&amp;wlkcid=c1"><img src="https://other.invalid/x.png">';
            const encoded=btoa(unescape(encodeURIComponent(sample)));
            let tries=0,images=0,resolveFile;
            // An illustrated announcement must start loading the actual
            // image even before the separate file lookup has returned.
            const fileReady=new Promise(resolve=>{resolveFile=resolve});
            const fetch=async(raw,opts)=>{
              const url=new URL(raw);
              if(url.origin!==location.origin||opts.mode!=='same-origin'||opts.redirect!=='error'||opts.credentials!=='same-origin')throw Error();
              if(url.pathname.endsWith('/beforeViewXs')){
                const done=await Promise.race([fileReady,new Promise(resolve=>setTimeout(()=>resolve(false),2200))]);
                if(!done)throw Error('serial attachment fetch');
                return new Response('<main>公告详情</main>');
              }
              if(url.pathname.endsWith('/viewCj'))return new Response('<div class="zy-content">'+gif+'</div><div class="fujian"><a href="/b/wlxt/kczy/zy/student/downloadFile/c1/file">文件.pdf</a></div>');
              if(url.pathname.endsWith('/pageListXsbyWgq')&&JSON.parse(opts.body.get('aoData'))[0].value==='c1'){
                tries++;
                return Response.json({result:'success',object:{aaData:[
                  {ggid:'n1',wlkcid:'other',ggnr:'wrong'},{ggid:'n2',ggnr:'other'},{ggid:'n1',wlkcid:'c1',ggnr:encoded}
                ]}});
              }
              if(url.pathname==='/b/wlxt/common/downloadFiles'&&url.searchParams.get('wjid')==='file1'&&
                 url.searchParams.get('wlkcid')==='c1'&&url.searchParams.get('_csrf')==='test-only'){
                images++;
                resolveFile(true);
                return new Response(Uint8Array.from(atob(photo.split(',')[1]),c=>c.charCodeAt(0)),{headers:{'content-type':'application/x-download'}});
              }
              throw Error();
            };
            const a=await readSchool('learn','',[],{kind:'gg',id:'n1',courseId:'c1',images:'yes'});
            const legacy=await readSchool('learn','',[],{kind:'gg',id:'n1',courseId:'c1'});
            if(legacy.parts?.[3]?.data!==photo||legacy.imageRevision!==a.imageRevision)throw Error('legacy notice without image hint');
            const b=await readSchool('learn','',[],{kind:'hw',id:'w1',courseId:'c1'});
            const c=await SchoolImages.read('&lt;img src=&quot;'+photo+'&quot;&gt;','/',SchoolText,fetch);
            const p=a.parts;
            if(tries!==2||images!==2||a.imageRevision?.length!==64||a.attachments.length||p.length!==5||p[0].text!=='第一段'||p[1].data!==photo||
              p[2].text!=='第二段'||p[3].data!==photo||p[4].issue!=='external'||b.attachments[0]?.key!=='file'||
              b.parts[0].data!==photo||c[0].data!==photo||/onerror|private|https:|data:image/.test(a.text)||
              /onerror|private|https:|_csrf/.test(JSON.stringify(p)))throw Error('inline picture ordering');
            return p;
            """
          let parts = try await sheet.web.callAsyncJavaScript(
            pictureTest, arguments: [:], in: nil, contentWorld: .defaultClient) as? [[String:String]]
          guard let parts, InlinePicture.checked(parts) == parts,
            InlinePicture.checked([["data":"data:image/png;base64,PGh0bWw+"],["data":"https://other.invalid/x.png"]])
              .allSatisfy({ $0["data"] == nil })
          else { exit(55) }
          print("Inline notice and homework images, order, decoding, scoped lookup and isolated bytes OK")
          sheet.actionPressed()
          try await Task.sleep(nanoseconds: 500_000_000)
          guard let form = sheet.composer, form.panel.isVisible else { exit(42) }
          form.reviewAnswer()
          guard form.message.stringValue.contains("正文或选择") else { exit(43) }
          form.answer.string = "Only checking the confirmation view"
          form.reviewAnswer()
          try await Task.sleep(nanoseconds: 450_000_000)
          guard let check = form.panel.attachedSheet else { exit(44) }
          form.panel.endSheet(check, returnCode: .alertFirstButtonReturn)
          try await Task.sleep(nanoseconds: 450_000_000)
          guard !form.sending else { exit(45) }
          form.cancel()
          try await Task.sleep(nanoseconds: 450_000_000)
          guard sheet.composer == nil else { exit(46) }
          print("Official form identity checks, empty answer guard, review and cancel OK")
          try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
          let destination = folder.appendingPathComponent("test.txt")
          for message in ["original", "replacement", "作业附件", "公告附件"] {
            sheet.transfer.testDestination = destination
            var saved: Bool?
            sheet.transfer.testCompletion = { saved = $0 }
            if message.hasSuffix("附件") {
              let homework = message == "作业附件"
              let body: [String: Any] = [
                "kind": homework ? "hw" : "gg", "courseId": "sample1",
                "value": homework ? "h123" : "n123",
                "request": "1", "key": homework ? "a" : "first", "group": message,
                "hint": "公告说明.pdf", "name": homework ? "题目 & 要求.pdf" : "公告说明.pdf",
              ]
              guard let target = AttachmentTarget(body, download: true),
                target.source == "learn",
                AttachmentTarget(["value": "../", "kind": "hw"], download: true) == nil
              else { exit(55) }
              // Only the final bytes are substituted. Validate the actual anchor
              // from schoolAction before routing it to WebKit's local blob download.
              let run =
                script + "\n" + fixtures + """
                  let triggered=0;
                  const handle=event=>{
                    const anchor=event.target;
                    const address=new URL(anchor.href);
                    if(anchor.download!==spec.name||address.origin!==location.origin||
                      address.pathname!==(spec.kind==='hw'?pdf:bulletin)||address.searchParams.get('_csrf')!=='test-only'){
                      event.preventDefault();return;
                    }
                    triggered++;
                    anchor.href=URL.createObjectURL(new Blob([text],{type:'application/octet-stream'}));
                  };
                  document.addEventListener('click',handle,true);
                  try{
                    if(await schoolAction('attachment',{...spec,key:'gone'})!=='changed'||triggered!==0)return false;
                    return await schoolAction('attachment',spec)==='opening'&&triggered===1&&calls===2;
                  }finally{document.removeEventListener('click',handle,true)}
                  """
              let result = try await sheet.web.callAsyncJavaScript(
                run, arguments: ["spec": target.fields, "text": message], in: nil,
                contentWorld: .defaultClient)
              guard result as? Bool == true else { exit(56) }
            } else {
              _ = try await sheet.web.evaluateJavaScript(
                """
                (()=>{let a=document.createElement('a');
                   a.href=URL.createObjectURL(new Blob(['\(message)'],{type:'text/plain'}));
                   a.download='test.txt';document.body.appendChild(a);a.click();a.remove();return true})()
                """)
            }
            for _ in 0..<30 {
              try await Task.sleep(nanoseconds: 200_000_000)
              if saved != nil { break }
            }
            print("WKDownload", saved ?? false, sheet.hint.stringValue)
            guard saved == true, (try? String(contentsOf: destination, encoding: .utf8)) == message
            else { exit(47) }
          }
          guard try FileManager.default.contentsOfDirectory(atPath: folder.path) == ["test.txt"]
          else { exit(48) }
          try FileManager.default.removeItem(at: folder)
          print("WKDownload staged save, replacement, temporary cleanup OK")
          exit(0)
        } catch {
          print("Synthetic transfer check", error)
          exit(49)
        }
      }
    }
  }
#endif
