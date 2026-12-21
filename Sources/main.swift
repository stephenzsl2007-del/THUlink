import Cocoa
import UniformTypeIdentifiers
import WebKit

@MainActor
final class Application: NSObject, NSApplicationDelegate, WKScriptMessageHandler,
  WKNavigationDelegate
{
  let window = NSWindow(
    contentRect: NSRect(x: 0, y: 0, width: 1240, height: 840),
    styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
    backing: .buffered, defer: false)
  let root = Bundle.main.resourceURL!.appendingPathComponent("Web", isDirectory: true)
  var folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    .appendingPathComponent("cn.local.qingxu", isDirectory: true)
  var dataFile: URL { folder.appendingPathComponent("campus.json") }
  var web: WKWebView!
  lazy var sync = SyncManager(app: self, testing: testing)
  var store: WKWebsiteDataStore { sync.store }
  var portal: Portal?
  var hall: HallSession?
  let library = PublicLibrary()
  var publicQuery: Task<Void, Never>?
  var planQuery: Task<Void, Never>?
  var overviewQuery: Task<Void, Never>?
  var attachmentLookup: Portal?
  var readyLearnReader: Portal?
  var learnReaderExpiry: Timer?
  var publicAreas = Set<String>()
  var publicFloor = ""
  var publicSections = [[String: Any]]()
  var onlineSeats = [String: [String: String]]()
  var operation: DirectJob?
  var roomReader: WKWebView?
  var readerExpiry: Timer?
  var workFile: WorkFile?
  var handledCommands = Set<String>()
  var publicDate = ""
  var publicBranch = ""
  var publicTime = Date.distantPast
  private var testing = false
  // Present the original transparent cards directly, without the system's
  // rounded backdrop for legacy app icons. Leave the signed bundle untouched.
  private func configureDockIcon() {
    guard let cards = NSImage(contentsOf: root.appendingPathComponent("tsinghua-cards.svg")),
      cards.isValid else { return }
    NSApp.applicationIconImage = cards
    let tile = NSApp.dockTile
    let view = NSImageView(frame: NSRect(origin: .zero, size: tile.size))
    view.image = cards
    view.imageScaling = .scaleProportionallyUpOrDown
    view.autoresizingMask = [.width, .height]
    tile.contentView = view
    tile.display()
  }

  func applicationDidFinishLaunching(_ note: Notification) {
    #if DEBUG
      testing = CommandLine.arguments.contains("--check")
      if testing {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent(
          "QingXuTest-" + UUID().uuidString, isDirectory: true)
      }
    #endif
    configureDockIcon()
    menus()
    window.title = "THUlink"
    window.titleVisibility = .hidden
    window.titlebarAppearsTransparent = true
    window.titlebarSeparatorStyle = .none
    window.isReleasedWhenClosed = false
    window.minSize = NSSize(width: 990, height: 690)
    window.backgroundColor = NSColor(calibratedRed: 0.97, green: 0.97, blue: 0.99, alpha: 1)
    let cfg = WKWebViewConfiguration()
    cfg.websiteDataStore = .nonPersistent()
    cfg.preferences.inactiveSchedulingPolicy = .throttle
    cfg.userContentController.add(self, name: "native")
    web = WKWebView(frame: window.contentView!.bounds, configuration: cfg)
    web.navigationDelegate = self
    web.autoresizingMask = [.width, .height]
    window.contentView = web
    window.center()
    if !testing {
      window.setFrameAutosaveName("QingXuMain")
      window.makeKeyAndOrderFront(nil)
      NSApp.activate(ignoringOtherApps: true)
    }
    web.loadFileURL(root.appendingPathComponent("index.html"), allowingReadAccessTo: root)
    #if DEBUG
      if testing && CommandLine.arguments.contains("--library-login-check") {
        checkLibraryLogin()
      } else if testing && CommandLine.arguments.contains("--calendar-check") {
        verifyStudentCalendar()
      } else if testing && CommandLine.arguments.contains("--login-layout-check") {
        verifyLoginLayout()
      } else if testing && CommandLine.arguments.contains("--keychain-check") {
        verifyKeychain()
      } else if testing && CommandLine.arguments.contains("--service-check") {
        verifyServicePages()
      } else if testing && CommandLine.arguments.contains("--map-check") {
        window.setFrame(NSRect(x: 0, y: 0, width: 1240, height: 840), display: true)
        window.orderBack(nil)
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { self.verifyMaps() }
      } else if testing && CommandLine.arguments.contains("--library-check") {
        measureLibrary()
      } else if testing && CommandLine.arguments.contains("--campus-check") {
        verifyPublicLibrary()
      } else if testing && CommandLine.arguments.contains("--file-check") {
        verifyFiles()
      } else if testing && CommandLine.arguments.contains("--login-check") {
        window.orderBack(nil)
        checkPortals()
      } else if testing && sync.testingSchedule {
        window.orderBack(nil)
        verifySchedule()
      } else if testing {
        window.setFrame(NSRect(x: 0, y: 0, width: 1240, height: 840), display: true)
        window.orderBack(nil)
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { self.runChecks() }
      }
    #endif
  }
  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
    !sync.keepRunning
  }
  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool
  {
    sync.show()
    return true
  }
  func menus() {
    let menu = NSMenu()
    NSApp.mainMenu = menu
    func sub(_ title: String) -> NSMenu {
      let item = NSMenuItem()
      let group = NSMenu(title: title)
      item.submenu = group
      menu.addItem(item)
      return group
    }
    let app = sub("THUlink")
    app.addItem(
      withTitle: "关于 THUlink", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)),
      keyEquivalent: "")
    app.addItem(withTitle: "数据与设置…", action: #selector(settings), keyEquivalent: ",").target = self
    app.addItem(.separator())
    app.addItem(withTitle: "隐藏 THUlink", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
    app.addItem(
      withTitle: "退出 THUlink", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    let edit = sub("编辑")
    for (name, sel, key) in [
      ("撤销", "undo:", "z"), ("重做", "redo:", "Z"), ("剪切", "cut:", "x"), ("拷贝", "copy:", "c"),
      ("粘贴", "paste:", "v"), ("全选", "selectAll:", "a"),
    ] {
      edit.addItem(withTitle: name, action: NSSelectorFromString(sel), keyEquivalent: key)
    }
    let view = sub("窗口")
    view.addItem(
      withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
    view.addItem(
      withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    NSApp.windowsMenu = view
  }
  @objc func settings() { if portal == nil && operation == nil { send("settings") } }
  func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
    if sync.clearing { return .terminateCancel }
    if portal?.silentFile == true {
      send("message", "文件下载中，请完成或取消后再退出。")
      return .terminateCancel
    }
    if operation?.writing == true {
      send("message", "正在等待学校回执，请稍后再退出。")
      return .terminateCancel
    }
    return .terminateNow
  }
  func webView(
    _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    let isLocal =
      action.request.url?.standardizedFileURL
      == root.appendingPathComponent("index.html").standardizedFileURL
    decisionHandler(isLocal ? .allow : .cancel)
  }
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }
  func send(_ event: String, _ payload: String = "") {
    web.callAsyncJavaScript(
      "window.receive(eventName,payload)", arguments: ["eventName": event, "payload": payload],
      in: nil, in: .page, completionHandler: nil)
  }
  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage
  ) {
    guard message.webView === web, message.frameInfo.isMainFrame,
      message.frameInfo.request.url?.isFileURL == true,
      let body = message.body as? [String: Any], let action = body["action"] as? String
    else { return }
    if testing && !(sync.testingSchedule && action == "auto")
      && !["load", "save", "erase", "interval", "remember", "logout", "status"].contains(action)
    {
      return
    }
    let value = body["value"] as? String ?? ""
    if sync.clearing && action != "status"
      && !(sync.configuringLogin && ["save", "load"].contains(action))
    {
      if action == "auto" { send("syncStopped") }
      if sync.configuringLogin {
        send("error", "正在更新钥匙串，请稍后再操作。")
        sync.settings()
      }
      return
    }
    if action == "prepareLearnReader" {
      prepareLearnReader()
      return
    }
    if action == "attachments" || action == "attachmentLogin" || action == "cancelAttachments" {
      if action == "cancelAttachments" { cancelAttachments() }
      else { requestAttachments(body, action: action) }
      return
    }
    if operation != nil
      && !["save", "status", "direct", "auto", "load", "stopQuery"].contains(action)
    {
      return
    }
    if portal?.silentFile == true
      && !["status", "save", "stopTransfer", "auto", "load", "direct", "clearWorkFile"].contains(
        action)
    {
      send("message", "请等待文件下载完成，或先取消下载。")
      return
    }
    switch action {
    case "stopTransfer":
      if let p = portal, p.silentFile {
        if p.transfer.task != nil { p.transfer.cancel() } else { p.finishFile("已取消下载。") }
      }
    case "direct": runDirect(value, body: body)
    case "endRoomRead": dropRoomReader()
    case "stopQuery": if operation?.writing == false { operation?.cancel() }
    case "workFile": chooseWorkFile(value)
    case "clearWorkFile": if workFile?.draft == value { workFile = nil }
    case "directLogin": openLogin(value)
    case "status":
      sync.updateStatus(value, hasSources: body["connected"] as? Bool == true)
    case "auto":
      sync.start(
        body["plans"] as? [[String: Any]] ?? [], forced: body["forced"] as? Bool == true,
        connect: body["connect"] as? Bool == true)
    case "setupLogin":
      sync.configureLogin()
    case "forgetLogin":
      if sync.allowsLoginChange { sync.modifyLogin(nil) }
    case "resumeLogin":
      sync.retryLogin()
    case "continueVerification":
      sync.continueVerification()
    case "remember":
      sync.resetSession(rememberChoice: value == "yes")
    case "interval":
      if let n = Int(value) { sync.setInterval(n) }
    case "load":
      endHall()
      workFile = nil
      cancelAttachments()
      dropLearnReader()
      sync.cancel()
      sync.settings()
      send("catalog", CampusService.json)
      if !FileManager.default.fileExists(atPath: dataFile.path) {
        send("loaded")
        return
      }
      do { send("loaded", try String(contentsOf: dataFile, encoding: .utf8)) } catch {
        send("loadError")
      }
    case "save":
      do {
        let fm = FileManager.default
        try fm.createDirectory(
          at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        let buffer = Data(value.utf8)
        guard let data = (try JSONSerialization.jsonObject(with: buffer)) as? [String: Any],
          data["version"] as? Int == 1
        else {
          send("error", "本地格式错误。")
          return
        }
        try buffer.write(to: dataFile, options: .atomic)
        try fm.setAttributes([.posixPermissions: 0o600], ofItemAtPath: dataFile.path)
      } catch { send("error", "本地保存失败。请检查剩余空间和应用支持目录权限。") }
    case "logout":
      sync.resetSession()
    case "erase":
      do {
        if FileManager.default.fileExists(atPath: dataFile.path) {
          try FileManager.default.removeItem(at: dataFile)
        }
        sync.resetSession(erase: true)
      } catch { send("error", "未能清空本地数据，请检查文件权限。") }
    case "import":
      let picker = NSOpenPanel()
      picker.allowedContentTypes = [.init(filenameExtension: "ics") ?? .data]
      picker.allowsMultipleSelection = false
      picker.beginSheetModal(for: window) { [weak self] result in
        guard result == .OK, let url = picker.url else { return }
        guard let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize,
          size <= 5_000_000,
          let s = try? String(contentsOf: url, encoding: .utf8)
        else {
          self?.send("error", "请选择不超过 5 MB 的 UTF-8 日历文件。")
          return
        }
        self?.send("import", s)
      }
    case "export":
      let panel = NSSavePanel()
      panel.nameFieldStringValue = "THUlink 日程.ics"
      panel.beginSheetModal(for: window) { [weak self] result in
        guard result == .OK, let url = panel.url else { return }
        do {
          try value.write(to: url, atomically: true, encoding: .utf8)
          self?.send("message", "已导出日历")
        } catch { self?.send("error", "未能保存日历。") }
      }
    case "hall": hallRequest(value, body)
    case "endHall": endHall()
    case "schoolIdentity":
      guard portal == nil, operation == nil, !sync.clearing else { return }
      let panel = Portal(
        "identity", role: "", vpn: false, ranges: [],
        detail: URL(string: "https://id.tsinghua.edu.cn/")!, store: store)
      present(panel)
    case "service":
      openService(
        value, role: body["role"] as? String ?? "bks", selection: body["selection"] as? String ?? ""
      )
    case "cancelLibrary", "cancelSection":
      planQuery?.cancel()
      publicQuery?.cancel()
      onlineSeats.removeAll()
      if action == "cancelLibrary" { publicAreas.removeAll() }
    case "spaces":
      seatNumbers(
        value, date: body["date"] as? String ?? "", branch: body["branch"] as? String ?? "",
        tomorrow: body["tomorrow"] as? Bool == true, ticket: body["ticket"] as? String ?? "")
    case "capacity":
      seatAvailability(
        value, tomorrow: body["tomorrow"] as? Bool == true, floor: body["floor"] as? String ?? "",
        force: body["force"] as? Bool == true)
    case "downloadAttachment":
      requestAttachments(body, action: action)
    case "homework", "homeworkDetail", "downloadFile", "previewFile":
      guard portal == nil, let item = SchoolItem(action, body: body) else {
        send("error", "无法确定课程或文件，请重新同步网络学堂。")
        return
      }
      let sheet = Portal(
        action, role: "", vpn: false, ranges: [], detail: item.destination, store: store, item: item
      )
      present(sheet, refresh: action == "homework" ? "learn" : nil)
    case "connect", "detail":
      let source = action == "detail" ? "detail" : value
      guard ["detail", "learn", "registrar", "info", "seats", "rooms"].contains(source),
        portal == nil
      else {
        return
      }
      var link: URL?
      if source == "registrar" && body["learnCalendar"] as? Bool == true {
        link = Portal.studentCalendar
      }
      if source == "detail" {
        guard let url = URL(string: value), Portal.isSchool(url),
          (url.host == "learn.tsinghua.edu.cn" && url.path.hasPrefix("/f/wlxt/"))
            || (url.host == "info.tsinghua.edu.cn" && url.path.hasPrefix("/f/info/"))
        else { return }
        link = url
      }
      let ranges = body["ranges"] as? [[String]] ?? []
      guard ranges.count <= 10,
        ranges.allSatisfy({
          $0.count == 2
            && $0.allSatisfy {
              $0.range(of: "^\\d{4}-\\d\\d-\\d\\d$", options: .regularExpression) != nil
            }
        })
      else { return }
      sync.cancel()
      let panel = Portal(
        source, role: body["role"] as? String ?? "bks", vpn: body["vpn"] as? Bool ?? false,
        ranges: ranges, detail: link, store: store)
      let refresh =
        link?.host == "learn.tsinghua.edu.cn" && link?.path.contains("/kcwj/") == true
        ? "learn" : nil
      present(panel, refresh: refresh)
    default: break
    }
  }
  #if DEBUG
    func runChecks() {
      guard let dir = ProcessInfo.processInfo.environment["CHECK_DIR"] else { exit(2) }
      Task { @MainActor in
        do {
          // Check the view attached to the Dock, including the clear space above the cards.
          guard let icon = NSApp.dockTile.contentView as? NSImageView,
            let pixels = icon.bitmapImageRepForCachingDisplay(in: icon.bounds)
          else { exit(14) }
          icon.cacheDisplay(in: icon.bounds, to: pixels)
          let x = pixels.pixelsWide / 2, h = pixels.pixelsHigh
          guard pixels.colorAt(x: x, y: h / 8)?.alphaComponent == 0,
            pixels.colorAt(x: x, y: h / 2)?.alphaComponent == 1,
            pixels.colorAt(x: x, y: h * 7 / 8)?.alphaComponent == 0
          else { exit(15) }
          try pixels.representation(using: .png, properties: [:])?.write(
            to: URL(fileURLWithPath: dir + "/dock.png"))
          print("Transparent Dock icon OK")
          let code = try String(contentsOfFile: dir + "/../Tests/checks.js", encoding: .utf8)
          for (n, key) in [
            "home", "week", "tasks", "notes", "courses", "settings", "connect", "details", "files",
            "library", "services", "small", "smallLibrary", "smallFiles", "smallServices",
            "deskRegistration", "deskMarks", "deskRooms", "deskRoomCache", "deskEvaluations", "deskGuides", "deskBlocked", "smallDone",
            "end", "restore", "settingsChange", "rememberOff", "rememberOn", "syncSample",
            "syncRecover", "afterLogout", "restoreOld", "newData", "newTasks", "textSafety",
            "attachments", "noticeFiles", "inlinePictures", "pictureZoom", "attachmentErrors", "newSeats",
            "newFloors", "reviewSeat", "receiptSeat", "submitWork", "workReview", "roomList",
            "roomTime", "roomConfirm", "roomCancel", "unifiedLogin", "examGroup", "examRooms", "academicDays", "academicWeek", "bookingColors", "welcome",
            "skyDay", "skyNight", "skyReturn", "erase",
          ].enumerated() {
            if key == "restore" {
              let data = try Data(contentsOf: dataFile)
              let perms =
                try FileManager.default.attributesOfItem(atPath: dataFile.path)[.posixPermissions]
                as? NSNumber
              guard perms?.intValue == 0o600, String(decoding: data, as: UTF8.self).contains("日历测试")
              else { exit(4) }
              web.reload()
              try await Task.sleep(nanoseconds: 650_000_000)
            }
            if key == "small" {
              window.setFrame(NSRect(x: 0, y: 0, width: 995, height: 700), display: true)
            }
            let result: Any? = try await withCheckedThrowingContinuation { continuation in
              web.callAsyncJavaScript(code, arguments: ["stage": key], in: nil, in: .page) {
                continuation.resume(with: $0)
              }
            }
            print(key, result ?? "no result")
            try await Task.sleep(nanoseconds: 320_000_000)
            if key == "rememberOff" && store.isPersistent { exit(12) }
            if key == "rememberOn" && !store.isPersistent { exit(13) }
            let image = try await web.takeSnapshot(configuration: nil)
            let rep = NSBitmapImageRep(data: image.tiffRepresentation!)!
            try rep.representation(using: .png, properties: [:])!.write(
              to: URL(fileURLWithPath: dir + "/\(n).png"))
          }
          if FileManager.default.fileExists(atPath: dataFile.path) { exit(5) }
          print("Local cache write, permissions, reload and erase OK")
          exit(0)
        } catch {
          print("TEST ERROR", error)
          exit(1)
        }
      }
    }
  #endif
}
let app = NSApplication.shared
let delegate = MainActor.assumeIsolated { Application() }
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
