#if DEBUG
  import Cocoa
  import WebKit

  @MainActor extension Application {
    // Test only the real native sheet in an isolated, empty test window.
    // There is no keychain or network callback in this test.
    func verifyLoginLayout() {
      guard let dir = ProcessInfo.processInfo.environment["CHECK_DIR"], sync.testing else {
        exit(60)
      }
      Task { @MainActor in
        for dark in [false, true] {
          let size = dark ? NSSize(width: 990, height: 690) : NSSize(width: 1240, height: 840)
          window.setContentSize(size)
          window.orderBack(nil)
          let form = LoginSheet()
          form.panel.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
          var saved = false
          form.present(on: window) { _ in saved = true }
          try? await Task.sleep(nanoseconds: 500_000_000)
          let root = form.panel.contentView!
          root.layoutSubtreeIfNeeded()
          let fields = [form.user, form.password]
          print(
            "Parent", size, "sheet", root.bounds, "fields", fields.map { $0.frame }, "buttons",
            form.dismiss.frame, form.save.frame)
          guard root.bounds.width >= 440, window.attachedSheet === form.panel, !form.save.isEnabled,
            fields.allSatisfy({
              $0.frame.width >= 390 && $0.frame.height >= 30 && root.bounds.contains($0.frame)
                && !$0.hasAmbiguousLayout
            }),
            form.user.frame.width == form.password.frame.width,
            !form.user.frame.intersects(form.password.frame),
            form.user.nextKeyView === form.password, root.bounds.contains(form.save.frame),
            root.bounds.contains(form.dismiss.frame),
            !form.save.frame.intersects(form.dismiss.frame)
          else { exit(61) }
          if let bitmap = root.bitmapImageRepForCachingDisplay(in: root.bounds) {
            // Include the window surface behind the content for a standalone preview.
            guard let context = NSGraphicsContext(bitmapImageRep: bitmap) else { exit(62) }
            NSGraphicsContext.saveGraphicsState()
            NSGraphicsContext.current = context
            form.panel.effectiveAppearance.performAsCurrentDrawingAppearance {
              NSColor.windowBackgroundColor.setFill()
              root.bounds.fill()
              root.displayIgnoringOpacity(root.bounds, in: context)
            }
            NSGraphicsContext.restoreGraphicsState()
            let path = dir + (dark ? "/login-dark.png" : "/login.png")
            try? bitmap.representation(using: .png, properties: [:])?.write(
              to: URL(fileURLWithPath: path))
          } else {
            exit(62)
          }
          form.user.stringValue = "sample-user"
          form.password.stringValue = "local-test-only"
          form.controlTextDidChange(Notification(name: NSControl.textDidChangeNotification))
          guard form.save.isEnabled else { exit(63) }
          if dark { form.save.performClick(nil) } else { form.dismiss.performClick(nil) }
          try? await Task.sleep(nanoseconds: 500_000_000)
          guard saved == dark, window.attachedSheet == nil, form.password.stringValue.isEmpty,
            form.user.stringValue.isEmpty
          else { exit(64) }
        }
        print("Light/dark login panels, save, cancel, cleanup OK")
        exit(0)
      }
    }

    // Local-only regression for the two separate success signals: authentication
    // can succeed even if the subsequent feed read goes offline.
    private func verifyRenewalPages(_ login: SchoolLogin) async {
      let header = #"<meta http-equiv="Content-Security-Policy" content="default-src 'none'">"#
      let url = URL(string: "https://info.tsinghua.edu.cn/f/info/gxfw_fg/common/index")!
      let body = header + "<body>我的工作台 校内资讯</body>"
      func panel(_ response: String) -> Portal {
        let p = Portal(
          "info", role: "bks", vpn: false, ranges: [], store: .nonPersistent(), automatic: true)
        p.web.configuration.userContentController.addUserScript(
          WKUserScript(
            source: response, injectionTime: .atDocumentStart, forMainFrameOnly: true,
            in: .defaultClient))
        p.renewal = login
        p.didTryLogin = true
        guard login.willSubmit("info") else { exit(94) }
        return p
      }
      let offline = panel("window.fetch=async()=>{throw Error('offline')}")
      let failedRead: Bool = await withCheckedContinuation { continuation in
        offline.backgroundResult = { data, auth in
          continuation.resume(returning: data == nil && !auth)
        }
        offline.web.loadHTMLString(body, baseURL: url)
      }
      guard failedRead, offline.acceptedLogin, login.status == .enabled else { exit(95) }
      print("School UI confirmed independently of a failed data fetch")
      let verify = panel(
        """
        window.fetch=async(url)=>Response.json({object:{dataList:[{bt:'测试',xxid:'1'}]}})
        """)
      let needsInput: Bool = await withCheckedContinuation { continuation in
        verify.backgroundResult = { data, auth in
          continuation.resume(returning: data == nil && auth)
        }
        verify.web.loadHTMLString(
          header + "<body>本次登录需要二次验证，请选择验证码方式。</body>",
          baseURL: URL(string: "https://id.tsinghua.edu.cn/"))
      }
      guard needsInput, verify.awaitingVerification, verify.presentVerification(), !verify.automatic
      else { exit(96) }
      let restored: Bool = await withCheckedContinuation { continuation in
        verify.didReturn = { data in continuation.resume(returning: data != nil) }
        verify.web.loadHTMLString(body, baseURL: url)
      }
      guard restored, login.confirmed("info"), login.status == .enabled else { exit(97) }
      print("Original verification view reopened; returning to signed-in content resumed the read")
    }

    func verifyKeychain() {
      Task { @MainActor in
        guard sync.testing else { exit(81) }
        let check = URL(string: "https://id.tsinghua.edu.cn/do/off/ui/auth/login/check")!
        let other = URL(string: "https://learn.tsinghua.edu.cn/")!
        guard Portal.allowsIdentityPost(check, credentialPage: true, trusted: true),
          !Portal.allowsIdentityPost(other, credentialPage: true, trusted: true),
          Portal.allowsIdentityPost(other, credentialPage: false, trusted: true),
          !Portal.allowsIdentityPost(other, credentialPage: false, trusted: false),
          !Portal.allowsIdentityPost(
            URL(string: "https://example.org/")!, credentialPage: false, trusted: true)
        else { exit(93) }
        let prefs = sync.preferences
        let login = sync.schoolLogin
        let fake = SchoolCredentials(username: UUID().uuidString, password: UUID().uuidString)
        let updated = SchoolCredentials(username: fake.username, password: UUID().uuidString)
        guard login.status == .off, await login.begin() == nil else { exit(82) }
        guard await login.save(fake) else {
          print("Cannot add isolated test item")
          exit(83)
        }
        guard let slot = prefs.string(forKey: "schoolLoginItem"), let id = UUID(uuidString: slot)
        else {
          _ = await login.remove()
          exit(84)
        }
        let test = SchoolKeychain(slot: id)
        let value = await login.begin()
        guard login.status == .enabled, SchoolLogin(prefs).status == .enabled,
          login.willSubmit("learn"),
          !login.willSubmit("learn"), !login.confirmed("info")
        else { exit(88) }
        let stopped = SchoolLogin(prefs)
        let again = await stopped.begin()
        let guarded =
          value?.username == fake.username && value?.password == fake.password
          && again == nil && stopped.status == .paused
        guard stopped.pendingSource == "learn", stopped.issue == .interrupted,
          stopped.confirmed("learn"), stopped.willSubmit("info")
        else { exit(89) }
        stopped.stopped(.rejected, source: "info")
        guard !stopped.confirmed("info"), SchoolLogin(prefs).issue == .rejected else { exit(90) }
        stopped.resume()
        let saved = await stopped.save(updated)
        let replacement = await stopped.begin()
        guard stopped.willSubmit("registrar") else { exit(91) }
        stopped.stopped(.verification, source: "registrar")
        guard stopped.confirmed("registrar"), stopped.issue == nil else { exit(92) }
        let resumed = SchoolLogin(prefs).status == .enabled
        let privatePrefs =
          !String(describing: prefs.dictionaryRepresentation()).contains(fake.username)
          && !String(describing: prefs.dictionaryRepresentation()).contains(updated.password)
        let removed = await stopped.remove()
        let absent = await Task.detached { test.load() == nil }.value
        print(
          "Test login keychain: protected", guarded, "updated",
          saved && replacement?.password == updated.password, "resumed", resumed, "private",
          privatePrefs, "removed", removed && absent)
        guard guarded, saved, replacement?.password == updated.password, resumed, privatePrefs,
          removed, absent, SchoolLogin(prefs).status == .off
        else { exit(85) }
        guard await login.save(fake) else { exit(86) }
        sync.resetSession(rememberChoice: false)
        for _ in 0..<60 {
          if !sync.clearing { break }
          try? await Task.sleep(nanoseconds: 100_000_000)
        }
        let clean =
          !sync.clearing && !sync.remember && login.status == .off
          && prefs.string(forKey: "schoolLoginItem") == nil
        if !clean {
          _ = await login.remove()
          exit(87)
        }
        print("Switching to temporary browsing removed test item.")
        prefs.set(UUID().uuidString, forKey: "schoolLoginItem")
        prefs.set("enabled", forKey: "schoolLoginState")
        Task { @MainActor in
          try? await Task.sleep(nanoseconds: 20_000_000_000)
          exit(98)
        }
        await verifyRenewalPages(SchoolLogin(prefs))
        prefs.removeObject(forKey: "schoolLoginItem")
        prefs.removeObject(forKey: "schoolLoginState")
        exit(0)
      }
    }
  }
#endif
