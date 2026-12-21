import Cocoa
import WebKit

#if DEBUG
  extension Application {
    // Simulate due times in an isolated profile. Real school login pages
    // must pause all four feeds without opening any windows or losing data.
    func verifySchedule() {
      Task { @MainActor in
        do {
          try await Task.sleep(nanoseconds: 1_500_000_000)
          let _ = try await web.evaluateJavaScript(
            """
            (() => {
              const seed=Campus.fresh();
              for (const k of ['learn','registrar','info','seats'])seed.sync[k]={time:Date.now()-1800000+2800};
              seed.tasks=[{source:'local',id:'local1',state:'todo',title:'Check',due:Date.now()+300000}];
              window.receive('loaded',JSON.stringify(seed));
              return true
            })()
            """)
          try await Task.sleep(nanoseconds: 500_000_000)
          guard sync.keepRunning && store.isPersistent else { exit(21) }
          window.close()
          for _ in 0..<60 {
            try await Task.sleep(nanoseconds: 1_000_000_000)
            guard !window.isVisible && portal == nil else { exit(22) }
            guard let raw = try? Data(contentsOf: dataFile),
              let cache = (try? JSONSerialization.jsonObject(with: raw)) as? [String: Any],
              let feeds = cache["sync"] as? [String: [String: Any]]
            else { continue }
            let paused = feeds.filter { $0.value["needsLogin"] as? Bool == true }
            if paused.count == 4 {
              guard (cache["tasks"] as? [[String: Any]])?.first?["id"] as? String == "local1" else {
                exit(23)
              }
              print("Menu bar timer ran after close. All four feeds paused on login. Cache OK.")
              sync.show()
              guard window.isVisible else { exit(24) }
              sync.setInterval(0)
              try await Task.sleep(nanoseconds: 500_000_000)
              guard !sync.keepRunning else { exit(25) }
              exit(0)
            }
            if feeds.count == 4 && feeds.allSatisfy({ $0.value["attempt"] != nil }) {
              print("Only these feeds detected expiration:", paused.keys)
              exit(26)
            }
          }
          print("Timed out waiting for background sync")
          exit(27)
        } catch {
          print(error)
          exit(28)
        }
      }
    }
    private func settled(_ web: WKWebView) async {
      for _ in 0..<60 {
        try? await Task.sleep(nanoseconds: 350_000_000)
        if !web.isLoading, let u = web.url, u.scheme == "https" {
          try? await Task.sleep(nanoseconds: 1_200_000_000)
          if !web.isLoading { return }
        }
      }
    }

    // Test only a fresh, signed-out view. Stop at the university's public sign-in page.
    private func verifyLearn(_ sheet: Portal) async throws {
      let web = sheet.web
      guard web.url?.host == "learn.tsinghua.edu.cn", web.url?.path == "/f/login" else {
        print("Network learning sign-in page missing")
        exit(6)
      }
      guard !sheet.read.isEnabled,
        sheet.canRead(URL(string: "https://learn.tsinghua.edu.cn/f/wlxt/index/course/student/")),
        !sheet.canRead(URL(string: "https://id.tsinghua.edu.cn/f/login"))
      else {
        print("Invalid read button state")
        exit(10)
      }
      let state = try await web.evaluateJavaScript(
        """
        (() => {
          const unsupported = document.body.innerText.includes('系统不支持您当前使用的浏览器');
          const login = Array.from(document.querySelectorAll('button, a, input, span, div'))
            .find(el => el.getBoundingClientRect().height > 0 &&
              (el.innerText || el.value || '').trim() === '登录');
          if (unsupported) return "unsupported";
          if (!login) return "no-login-button";
          const r = login.getBoundingClientRect();
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          if (!hit || !login.contains(hit)) return "blocked";
          hit.click();
          return "login";
        })()
        """)
      print("Learn landing page:", state ?? "-")
      guard state as? String == "login" else { exit(7) }
      await settled(web)
      print("After login button:", web.url?.host ?? "-", web.title ?? "-")
      guard web.url?.host == "id.tsinghua.edu.cn", !web.isLoading, !sheet.read.isEnabled else {
        exit(8)
      }
    }

    // No live account or network. Exercise the same page/isolated-world
    // handoff and sheet callback used by the actual student calendar.
    func verifyStudentCalendar() {
      let view = Portal(
        "registrar", role: "bks", vpn: false, ranges: [["2026-12-01", "2026-12-21"]],
        detail: Portal.studentCalendar, store: .nonPersistent(), automatic: true)
      guard view.canRead(Portal.studentCalendar),
        !view.canRead(URL(string: "https://learn.tsinghua.edu.cn/f/wlxt/index/course/student/")),
        !view.canRead(URL(string: "https://learn.tsinghua.edu.cn/f/wlxt/calendar/student/viewer")),
        !view.canRead(URL(string: "http://learn.tsinghua.edu.cn/f/wlxt/calendar/student/view")),
        view.canRead(URL(string: "https://zhjw.cic.tsinghua.edu.cn/jxmh.do")),
        view.web.configuration.applicationNameForUserAgent?.contains("Safari/") == true
      else { exit(71) }
      view.backgroundResult = { data, _ in
        guard let data,
          let selection = (try? JSONSerialization.jsonObject(with: Data(data.utf8)))
            as? [String: Any],
          selection["source"] as? String == "registrar",
          selection["learnCalendar"] as? Bool == true,
          let calendar = selection["events"] as? [[String: Any]],
          calendar.count == 1, calendar[0]["title"] as? String == "实验课",
          calendar[0]["location"] as? String == "东楼"
        else {
          print("Failed to read test view")
          exit(72)
        }
        print(
          "Verified Learn URL, desktop user agent, two WebKit contexts and actual calendar import callback"
        )
        exit(0)
      }
      let html = """
        <html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'"></head>
        <body><div id="calendar" class="fc fc-ltr"></div>
        <script>
          function fullCalendar(type){
            if(type==='getDate')return new Date(2026,11,20,12);
            if(type==='getView')return {name:'month'};
            if(type==='clientEvents')return [{title:'实验课',dd:'东楼',start:new Date(2026,11,3,8),end:new Date(2026,11,3,9,35)}];
          }
          const jq=()=>({fullCalendar});jq.fn={fullCalendar};jq.active=0;window.jQuery=jq;
        </script></body></html>
        """
      view.web.loadHTMLString(html, baseURL: Portal.studentCalendar)
      Task { @MainActor in
        try? await Task.sleep(nanoseconds: 15_000_000_000)
        print("Test timeout", view.web.url?.path ?? "-")
        exit(73)
      }
    }
    func checkLibraryLogin() {
      Task { @MainActor in
        let origin = URL(string: "https://id.tsinghua.edu.cn/")!
        let url = URL(string: "http://seat.lib.tsinghua.edu.cn/api/id_tsinghua_callback")!
        var request = URLRequest(url: url)
        guard Portal.secureSeatReturn(request, from: origin)?.scheme == "https",
          Portal.secureSeatReturn(request, from: Portal.studentCalendar) == nil,
          Portal.secureSeatReturn(URLRequest(url: url.appendingPathComponent("x")), from: origin)
            == nil,
          Portal.secureSeatReturn(
            URLRequest(url: URL(string: "http://example.com/api/id_tsinghua_callback")!),
            from: origin) == nil
        else { exit(94) }
        request.httpMethod = "POST"
        guard Portal.secureSeatReturn(request, from: origin) == nil else { exit(95) }
        var ok = true
        for kind in ["seats", "rooms"] {
          let p = Portal(
            kind, role: "bks", vpn: false, ranges: [], store: .nonPersistent(), automatic: true)
          p.renewal = sync.schoolLogin
          let auth: Bool = await withCheckedContinuation { resume in
            p.startRefresh { _, login in resume.resume(returning: login) }
          }
          let form = Portal.isLoginForm(p.web.url)
          print(
            kind, "school sign-in", auth, "form", form, "redirected", p.libraryRedirected,
            "trusted", p.trustedRoute, "host", p.web.url?.host ?? "none", "no password",
            !p.didTryLogin)
          ok = ok && auth && form && p.trustedRoute && !p.didTryLogin
        }
        exit(ok ? 0 : 99)
      }
    }
    func checkPortals() {
      Task { @MainActor in
        for kind in ["learn", "info", "registrar", "seats"] {
          let hidden = Portal(
            kind, role: "bks", vpn: kind == "registrar", ranges: [], store: .nonPersistent(),
            automatic: true)
          if kind != "seats" { hidden.renewal = sync.schoolLogin }
          let requiresLogin: Bool = await withCheckedContinuation { continuation in
            hidden.startRefresh { data, needsLogin in
              guard data == nil, !hidden.window.isVisible else { exit(11) }
              print(
                "Silent refresh", kind, hidden.web.url?.host ?? "-", hidden.web.title ?? "-",
                needsLogin)
              continuation.resume(returning: needsLogin)
            }
          }
          if kind != "seats"
            && (!Portal.isLoginForm(hidden.web.url) || hidden.didTryLogin || !hidden.trustedRoute)
          {
            print(
              "Unrecognized route", kind, hidden.didOpenHome, hidden.didOpenSSO, hidden.trustedRoute
            )
            exit(32)
          }
          if kind != "seats", let url = hidden.web.url {
            let ready: Bool = await withCheckedContinuation { continuation in
              hidden.web.callAsyncJavaScript(
                Portal.loginForm, arguments: ["checkOnly": true, "expected": url.absoluteString],
                in: nil, in: .defaultClient
              ) { result in
                continuation.resume(returning: (try? result.get() as? Bool) == true)
              }
            }
            print("Background form recognized", kind, ready, hidden.web.hasOnlySecureContent)
            if !ready || !hidden.web.hasOnlySecureContent { exit(33) }
          }
          if !requiresLogin {
            print("No login redirect for", kind)
            exit(29)
          }
          let sheet = Portal(
            kind, role: "bks", vpn: kind == "registrar", ranges: [], store: .nonPersistent())
          window.beginSheet(sheet.window, completionHandler: nil)
          sheet.didReturn = { [weak sheet] _ in
            guard let sheet = sheet else { return }
            self.window.endSheet(sheet.window)
          }
          await settled(sheet.web)
          print(
            "Portal", kind, sheet.web.url?.host ?? "-", sheet.web.title ?? "-",
            sheet.hint.stringValue, sheet.web.frame.size)
          if kind == "learn" {
            do { try await verifyLearn(sheet) } catch {
              print("Login check could not complete")
              exit(9)
            }
          }
          if ["learn", "info", "registrar"].contains(kind) {
            let ok = await sheet.eligibleForm()
            print(
              "Recognized empty school form", kind, ok, "allowed path",
              Portal.isLoginForm(sheet.web.url), "secure", sheet.web.hasOnlySecureContent)
            if !ok { exit(31) }
          }
          sheet.closePage()
          try? await Task.sleep(nanoseconds: 500_000_000)
          guard window.attachedSheet == nil else {
            print("Sheet close failed")
            exit(3)
          }
        }
        exit(0)
      }
    }
  }
#endif
