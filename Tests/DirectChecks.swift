import Cocoa
import WebKit

#if DEBUG
  @MainActor extension Application {
    // A local document and a synthetic transport in the same isolated world.
    // No external connections, session storage, or live writes are used.
    func checkDirectFlows() async throws {
      func check(
        _ op: String, _ url: URL, _ args: [String: Any], html: String = "", fixture: String,
        expects: String
      ) async {
        let job = DirectJob(op: op, target: url, fields: args, store: .nonPersistent())
        job.samplePage =
          "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'\"><meta name=\"_csrf\" content=\"sample\">"
          + html
        job.page.configuration.userContentController.addUserScript(
          WKUserScript(
            source: fixture, injectionTime: .atDocumentStart, forMainFrameOnly: true,
            in: .defaultClient))
        let result: [String: Any] = await withCheckedContinuation { c in
          job.begin { value in c.resume(returning: value) }
        }
        guard result["code"] as? String == expects, job.page.window == nil,
          !job.page.configuration.websiteDataStore.isPersistent
        else {
          print("Unexpected hidden result", op, result["code"] ?? "-")
          exit(61)
        }
        print("Offscreen", op, expects, "OK")
      }
      let work: [String: Any] = [
        "courseId": "course", "assignment": "assignment", "value": "assignment", "course": "课程",
        "title": "实验", "reviewed": true, "answer": "说明", "name": "作业.txt", "file": "eA==",
        "size": 1,
      ]
      let item = SchoolItem("homework", body: work)!
      let learn = """
        let attempts=0;
        window.fetch=async(url,options)=>{
          const u=new URL(url);
          if(u.pathname.endsWith('/zyListWj'))return Response.json({result:'success',object:{aaData:[{
            xszyid:'assignment',wlkcid:'course',bt:'实验',zytjfs:2,zywcfs:1,jzsj:'2099-10-31 12:00'
          }]}});
          if(!u.pathname.endsWith('/tjzy')||++attempts!==1||options.body.get('fileupload').name!=='作业.txt'||options.body.get('zynr')!=='<p>说明</p>')throw Error();
          return Response.json({result:'success'});
        }
        """
      await check("submit", item.destination, work, fixture: learn, expects: "sent")
      let format = DateFormatter()
      format.dateFormat = "yyyy-MM-dd"
      format.timeZone = TimeZone(identifier: "Asia/Shanghai")
      let day = format.string(from: Date().addingTimeInterval(86400))
      let u = URL(
        string:
          "https://seat.lib.tsinghua.edu.cn/web/seat3?area=45&segment=1234&day=\(day)&startTime=08:00&endTime=22:00"
      )!
      let choice: [String: Any] = [
        "date": day, "section": "45", "sectionName": "A阅览区", "floor": "37", "from": "08:00",
        "end": "22:00", "segment": "1234", "seatId": "721", "name": "A012", "reviewed": true,
      ]
      let seat = """
        const seat={status:1,id:721,name:'A012',no:'A012',area_name:'A阅览区'};
        window.fetch=async(address,opts)=>{
          if(opts.method!=='GET')throw Error();
          const path=new URL(address).pathname;
          if(path.startsWith('/web/seat2/'))return new Response('var webdisable=[41,28];');
          const list=path.includes('/areadays/')?[{day:'\(day)',id:1234,startTime:{date:'\(day) 08:00'},endTime:{date:'\(day) 22:00'}}]:
            path.includes('/areas/')?{childArea:[{id:45,name:'A阅览区',isValid:1,type:1}]}:[seat];
          return Response.json({data:{list}});
        };
        window.addEventListener('DOMContentLoaded',()=>{
          const li=document.querySelector('li');
          li.setAttribute('data-data',JSON.stringify(seat));
          li.addEventListener('click',()=>{
            const div=document.createElement('div');
            div.className='ui-dialog';
            div.innerHTML='<div class="bookTipInfo"><p class="book-times">预约时间：\(day) 08:00 - 22:00</p><p class="book-spaces">北馆 - A阅览区 - A012号座位</p></div><button>确定</button>';
            document.body.appendChild(div);
            div.querySelector('button').addEventListener('click',()=>{div.innerHTML='<div class="bookTipInfo">预约成功</div>'});
          });
        });
        """
      let li = "<ul><li class='seat' data-no='721'>A012</li></ul>"
      await check("seat", u, choice, html: li, fixture: seat, expects: "booked")
      await check(
        "seat", u, choice, html: li, fixture: seat.replacingOccurrences(of: "41,28", with: "41,45"),
        expects: "onsite")
      await check(
        "seat", u, choice, html: li,
        fixture: seat.replacingOccurrences(of: "A012号座位", with: "A013号座位"), expects: "changed")
      await check(
        "seat", u, choice, html: "<button class='login-btn'>登录</button>", fixture: seat,
        expects: "login")
      let room = """
        let writes=0;
        window.fetch=async(url,opts)=>{
          if(url.includes('/auth/userInfo'))return Response.json({code:0,data:{accNo:100}});
          if(opts.method==='GET')return Response.json({code:0,data:[{devId:3,kindId:1,devName:'301',labName:'北馆',minUser:1,maxUser:1,
            openStart:'08:00',openEnd:'22:00',resvInfo:[],resvRule:{minResvTime:60,maxResvTime:180}}]});
          const post=JSON.parse(opts.body);
          if(++writes!==1||post.resvDev[0]!==3||post.resvMember[0]!==100||post.resvBeginTime!=='\(day) 09:00')throw Error();
          return Response.json({code:0,data:true});
        }
        """
      let single: [String: Any] = [
        "kind": "1", "date": day, "from": "09:00", "end": "10:00", "area": "北馆", "name": "301",
        "room": "3", "reviewed": true,
      ]
      await check(
        "roomBook", URL(string: "https://cab.lib.tsinghua.edu.cn/")!, single, fixture: room,
        expects: "booked")
      let roomURL = URL(string: "https://cab.lib.tsinghua.edu.cn/")!
      let roomStore = WKWebsiteDataStore.nonPersistent()
      let initial = DirectJob(op: "roomList", target: roomURL, fields: [:], store: roomStore)
      initial.samplePage =
        "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'\">"
      initial.page.configuration.userContentController.addUserScript(
        WKUserScript(
          source: room, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .defaultClient)
      )
      let kinds: [String: Any] = await withCheckedContinuation { c in
        initial.begin { value in c.resume(returning: value) }
      }
      guard kinds["code"] as? String == "ok" else { exit(68) }
      let next = DirectJob(
        op: "roomDay", target: roomURL, fields: single, store: roomStore, previous: initial.page)
      guard next.warm, next.page === initial.page else { exit(69) }
      let choices: [String: Any] = await withCheckedContinuation { c in
        next.begin { value in c.resume(returning: value) }
      }
      guard (choices["choices"] as? [[String: Any]])?.count == 1 else { exit(70) }
      let other = DirectJob(
        op: "roomDay", target: roomURL, fields: single, store: .nonPersistent(),
        previous: initial.page)
      let update = DirectJob(
        op: "roomBook", target: roomURL, fields: single, store: roomStore, previous: initial.page)
      guard !other.warm && !update.warm else { exit(71) }
      print("Room read reuse and write/profile separation OK")
      let records =
        "<table><thead><tr><th>预约编号</th></tr></thead><tbody><tr><td>1</td><td>01</td><td>北馆</td><td>\(day) 09:00</td><td></td><td>预约成功</td></tr></tbody></table>"
      await check(
        "seatRecords", URL(string: CampusService.seatRecords)!, [:], html: records, fixture: "",
        expects: "ok")
      let cancelScript = """
        window.addEventListener('DOMContentLoaded',()=>{
          const row=document.querySelector('tbody tr');
          row.cells[6].querySelector('button').addEventListener('click',()=>{
            const dialog=document.createElement('div');
            dialog.className='ui-dialog';
            dialog.innerHTML='<p>是否取消预约</p><button>确定</button>';
            document.body.appendChild(dialog);
            dialog.querySelector('button').onclick=()=>{row.cells[5].textContent='已取消'};
          });
        });
        """
      let cancellable = records.replacingOccurrences(
        of: "预约成功</td>", with: "预约成功</td><td><button>取消预约</button></td>")
      let cancelFields: [String: Any] = [
        "order": "01", "location": "北馆", "status": "预约成功", "reviewed": true,
        "start": Int(format.date(from: day)!.timeIntervalSince1970 + 9 * 3600) * 1000,
      ]
      await check(
        "seatCancel", URL(string: CampusService.seatRecords)!, cancelFields, html: cancellable,
        fixture: cancelScript, expects: "cancelled")
      await check(
        "seatCancel", URL(string: CampusService.seatRecords)!, cancelFields,
        html: cancellable.replacingOccurrences(of: "09:00", with: "10:00"),
        fixture: cancelScript, expects: "changed")
      let file = FileManager.default.temporaryDirectory.appendingPathComponent(
        "QingXu-sample-" + UUID().uuidString)
      try Data("test".utf8).write(to: file)
      let chosen = WorkFile(file, draft: "sample")
      guard chosen?.data()?.count == 4 else { exit(62) }
      try Data("changed".utf8).write(to: file)
      guard chosen?.data() == nil else { exit(63) }
      try FileManager.default.removeItem(at: file)
      let signIn = Portal(
        "loginOnly", role: "", vpn: false, ranges: [],
        detail: URL(string: CampusService.seatRecords), store: .nonPersistent())
      present(signIn)
      guard window.contentView !== web, signIn.web.window === window, !signIn.window.isVisible
      else { exit(64) }
      signIn.closePage()
      guard window.contentView === web, portal == nil else { exit(65) }
      print("In-place sign in and modified-file checks OK")
      let download = Portal(
        "downloadFile", role: "", vpn: false, ranges: [], detail: item.destination,
        store: .nonPersistent())
      present(download)
      guard window.contentView === web, download.web.window?.isVisible != true, download.silentFile
      else {
        exit(66)
      }
      download.web.loadHTMLString(
        "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'\"><p>test</p>",
        baseURL: item.destination)
      try await Task.sleep(nanoseconds: 800_000_000)
      download.transfer.testDestination = file
      var saved: Bool?
      download.transfer.testCompletion = { saved = $0 }
      _ = try await download.web.evaluateJavaScript(
        """
        (()=>{const link=document.createElement('a');link.download='sample.txt';
        link.href=URL.createObjectURL(new Blob(['test'],{type:'text/plain'}));document.body.append(link);link.click();return true})()
        """)
      for _ in 0..<40 {
        if saved != nil { break }
        try await Task.sleep(nanoseconds: 150_000_000)
      }
      guard saved == true, portal == nil, window.contentView === web,
        (try? Data(contentsOf: file)) == Data("test".utf8)
      else { exit(67) }
      try FileManager.default.removeItem(at: file)
      print("Offscreen WKDownload and dashboard restoration OK")
    }
  }
#endif
