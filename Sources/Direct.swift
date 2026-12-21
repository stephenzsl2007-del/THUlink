import AppKit
import WebKit

// Local UI owns the draft. The selected URL is held only in this process
// and the file is read only after a reviewed submission.
struct WorkFile {
  let draft: String
  let key = UUID().uuidString
  let url: URL
  let modified: Date
  let size: Int
  init?(_ url: URL, draft: String) {
    guard
      let p = try? url.resourceValues(forKeys: [
        .fileSizeKey, .isRegularFileKey, .contentModificationDateKey, .isSymbolicLinkKey,
      ]),
      p.isRegularFile == true, p.isSymbolicLink == false, let size = p.fileSize,
      (1...20 * 1024 * 1024).contains(size), let date = p.contentModificationDate,
      url.lastPathComponent.rangeOfCharacter(from: .controlCharacters) == nil
    else { return nil }
    self.url = url
    self.size = size
    self.modified = date
    self.draft = draft
  }
  func data() -> Data? {
    guard let current = WorkFile(url, draft: draft), current.modified == modified,
      current.size == size,
      let bytes = try? Data(contentsOf: url), bytes.count == size
    else { return nil }
    return bytes
  }
}

// This transport has no window and no script message bridge. It shares only
// the app's school profile, with no access to Safari, files or the dashboard.
@MainActor final class DirectJob: NSObject, WKNavigationDelegate, WKUIDelegate {
  let page: WKWebView
  let operation: String
  let warm: Bool
  static let browse: Set<String> = ["roomList", "roomDay"]
  let writing: Bool
  let target: URL
  var fields: [String: Any]
  var timer: Timer?
  var started = false
  #if DEBUG
    var samplePage: String?
  #endif
  var completion: (([String: Any]) -> Void)?
  static let writes: Set<String> = ["seat", "seatCancel", "submit", "roomBook", "roomCancel"]
  static let roomOps: Set<String> = [
    "roomList", "roomDay", "roomBook", "roomRecords", "roomCancel",
  ]
  init(
    op: String, target: URL, fields: [String: Any], store: WKWebsiteDataStore,
    previous: WKWebView? = nil
  ) {
    operation = op
    writing = Self.writes.contains(op)
    self.target = target
    self.fields = fields
    let config = WKWebViewConfiguration()
    config.websiteDataStore = store
    if op == "submit" {
      let v =
        Bundle(path: "/Applications/Safari.app")?.object(
          forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "17.0"
      config.applicationNameForUserAgent = "Version/\(v) Safari/605.1.15 THUlink/1.9.4"
    }
    if let previous, Self.browse.contains(op), previous.configuration.websiteDataStore === store,
      !previous.isLoading, let u = previous.url, Portal.isSchool(u),
      u.host == "cab.lib.tsinghua.edu.cn", u.path == "/"
    {
      page = previous
      warm = true
    } else {
      page = WKWebView(frame: NSRect(x: 0, y: 0, width: 1366, height: 850), configuration: config)
      warm = false
    }
    super.init()
    page.navigationDelegate = self
    page.uiDelegate = self
  }
  func begin(_ callback: @escaping ([String: Any]) -> Void) {
    completion = callback
    timer = Timer.scheduledTimer(
      withTimeInterval: operation == "submit" ? 165 : (writing ? 90 : 40), repeats: false
    ) { [weak self] _ in
      Task { @MainActor in self?.stop("unavailable") }
    }
    if warm {
      execute(page)
      return
    }
    #if DEBUG
      if CommandLine.arguments.contains("--check") {
        guard let samplePage else {
          stop("blocked")
          return
        }
        page.loadHTMLString(samplePage, baseURL: target)
        return
      }
    #endif
    page.load(
      URLRequest(url: target, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 25))
  }
  func end(_ result: [String: Any]) {
    guard let callback = completion else { return }
    completion = nil
    timer?.invalidate()
    fields.removeAll()
    page.navigationDelegate = nil
    page.uiDelegate = nil
    page.stopLoading()
    callback(result)
  }
  func cancel() { if !writing { end(["code": "cancelledQuery"]) } }
  private func stop(_ code: String) { end(["code": started && writing ? "unknown" : code]) }
  func webView(
    _ w: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    guard let url = action.request.url, Portal.isSchool(url), !action.shouldPerformDownload else {
      decisionHandler(.cancel)
      return
    }
    if action.targetFrame?.isMainFrame != false && url.host != target.host {
      decisionHandler(.cancel)
      stop("login")
      return
    }
    decisionHandler(.allow)
  }
  func webView(_ w: WKWebView, didFinish navigation: WKNavigation!) {
    execute(w)
  }
  private func execute(_ w: WKWebView) {
    guard !started, completion != nil else { return }
    guard let u = w.url, Portal.isSchool(u), u.host == target.host,
      [target.path, "/home" + target.path].contains(u.path),
      !["登录超时", "登录失效", "登录已过期", "统一身份认证"].contains(where: { w.title?.contains($0) == true })
    else {
      stop("login")
      return
    }
    if operation == "submit" {
      guard let item = SchoolItem("homework", body: fields), item.matchesForm(u) else {
        stop("login")
        return
      }
    }
    guard let resource = Bundle.main.url(forResource: "direct", withExtension: "js"),
      let script = try? String(contentsOf: resource, encoding: .utf8),
      let actions = Portal.actionSource
    else {
      stop("unavailable")
      return
    }
    started = true
    var scriptBody =
      (operation == "submit" ? actions + "\n" : "") + script
      + "\nreturn JSON.stringify(await runSchoolTask(op,params))"
    if operation == "seatRecords" {
      guard let reader = Bundle.main.url(forResource: "reader", withExtension: "js"),
        let source = try? String(contentsOf: reader, encoding: .utf8)
      else {
        stop("unavailable")
        return
      }
      scriptBody =
        source + """
          try{
            const result=await readSchool('seats','',[]);
            return JSON.stringify({code:'ok',bookings:result.bookings});
          }catch(e){return JSON.stringify({code:e.requiresLogin?'login':'unavailable'})}
          """
    }
    w.callAsyncJavaScript(
      scriptBody, arguments: ["op": operation, "params": fields], in: nil, in: .defaultClient
    ) { [weak self] result in
      guard let self, self.completion != nil else { return }
      guard case .success(let value) = result, let text = value as? String,
        let row = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
        row["code"] is String
      else {
        self.stop("unavailable")
        return
      }
      self.end(row)
    }
    fields.removeAll()
  }
  func webView(_ w: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    stop("unavailable")
  }
  func webView(
    _ w: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error
  ) { stop("unavailable") }
  func webViewWebContentProcessDidTerminate(_ w: WKWebView) { stop("unavailable") }
  func webView(
    _ w: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void
  ) {
    completionHandler(false)
  }
  func webView(
    _ w: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void
  ) {
    completionHandler()
    if message.contains("登录") { end(["code": "login"]) }
  }
}

@MainActor extension Application {
  func sendData(_ event: String, _ fields: [String: Any]) {
    if let bytes = try? JSONSerialization.data(withJSONObject: fields) {
      send(event, String(decoding: bytes, as: UTF8.self))
    }
  }
  func chooseWorkFile(_ draft: String) {
    guard UUID(uuidString: draft) != nil, window.attachedSheet == nil else { return }
    let picker = NSOpenPanel()
    picker.canChooseDirectories = false
    picker.allowsMultipleSelection = false
    picker.prompt = "选择附件"
    picker.message = "只在确认提交后上传到网络学堂，最多 20 MB。"
    picker.beginSheetModal(for: window) { [weak self] reply in
      guard let self, reply == .OK, let url = picker.url else { return }
      guard let file = WorkFile(url, draft: draft) else {
        self.sendData("workFile", ["draft": draft, "error": true])
        return
      }
      self.workFile = file
      self.sendData(
        "workFile",
        ["draft": draft, "key": file.key, "size": file.size, "name": url.lastPathComponent])
    }
  }
  func dropRoomReader() {
    readerExpiry?.invalidate()
    readerExpiry = nil
    roomReader?.stopLoading()
    roomReader = nil
  }
  func openLogin(_ source: String) {
    dropRoomReader()
    let urls = [
      "learn": "https://learn.tsinghua.edu.cn/", "seat": CampusService.seatRecords,
      "room": "https://cab.lib.tsinghua.edu.cn/#/ic/home",
    ]
    guard let address = urls[source], let url = URL(string: address), portal == nil,
      operation == nil
    else { return }
    let view = Portal("loginOnly", role: "", vpn: false, ranges: [], detail: url, store: store)
    present(view)
  }
  func runDirect(_ op: String, body: [String: Any]) {
    guard let key = body["request"] as? String, UUID(uuidString: key) != nil else { return }
    func reply(_ code: String) { sendData("direct", ["request": key, "code": code]) }
    let writing = DirectJob.writes.contains(op)
    guard portal == nil, !sync.clearing, window.attachedSheet == nil, operation == nil else {
      reply("busy")
      return
    }
    guard var args = body["fields"] as? [String: Any],
      !writing || args["reviewed"] as? Bool == true,
      !handledCommands.contains(key)
    else {
      reply("blocked")
      return
    }
    var target: URL?
    switch op {
    case "submit":
      guard let task = SchoolItem("homework", body: args), let answer = args["answer"] as? String,
        answer.utf16.count <= 40000, let draft = args["draft"] as? String,
        UUID(uuidString: draft) != nil
      else {
        reply("blocked")
        return
      }
      let fileKey = args["fileKey"] as? String
      args = [
        "value": task.id, "assignment": task.id, "courseId": task.courseId, "course": task.course,
        "title": task.title, "reviewed": true, "answer": answer,
      ]
      if let fileKey, !fileKey.isEmpty {
        guard let file = workFile, file.draft == draft, file.key == fileKey, let bytes = file.data()
        else {
          reply("file")
          return
        }
        args["file"] = bytes.base64EncodedString()
        args["name"] = file.url.lastPathComponent
        args["size"] = file.size
      } else if answer.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
        reply("empty")
        return
      }
      target = task.destination
    case "seat":
      guard let name = args["name"] as? String, let match = onlineSeats[name],
        Date().timeIntervalSince(publicTime) < 600,
        [
          "section", "date", "seatId", "branch", "segment", "from", "end", "floorName",
          "sectionName",
        ].allSatisfy({ match[$0] == args[$0] as? String })
      else {
        reply("changed")
        return
      }
      args = match
      args["reviewed"] = true
      var url = URLComponents(string: "https://seat.lib.tsinghua.edu.cn/web/seat3")!
      url.queryItems = [
        ("area", "section"), ("day", "date"), ("segment", "segment"), ("startTime", "from"),
        ("endTime", "end"),
      ].map { URLQueryItem(name: $0.0, value: match[$0.1]) }
      target = url.url
    case "seatRecords", "seatCancel": target = URL(string: CampusService.seatRecords)
    default:
      if DirectJob.roomOps.contains(op) { target = URL(string: "https://cab.lib.tsinghua.edu.cn/") }
    }
    guard let target, Portal.isSchool(target) else {
      reply("blocked")
      return
    }
    if writing {
      handledCommands.insert(key)
      sync.cancel()
      cancelAttachments()
    }
    let job = DirectJob(op: op, target: target, fields: args, store: store, previous: roomReader)
    readerExpiry?.invalidate()
    roomReader = nil
    operation = job
    job.begin { [weak self, weak job] result in
      guard let self, let job, self.operation === job else { return }
      self.operation = nil
      // Reuse only a successful browse document. Each change still checks
      // the profile and availability. Writes and records use fresh pages.
      if DirectJob.browse.contains(op), result["code"] as? String == "ok" {
        self.roomReader = job.page
        self.readerExpiry = Timer.scheduledTimer(withTimeInterval: 60, repeats: false) {
          [weak self] _ in
          Task { @MainActor in self?.dropRoomReader() }
        }
      }
      if op == "submit", result["code"] as? String == "sent" { self.workFile = nil }
      if op == "seat", ["unknown", "booked", "changed"].contains(result["code"] as? String ?? "") {
        self.onlineSeats.removeAll()
        self.library.invalidateAvailability()
      }
      if op == "seatCancel" { self.library.invalidateAvailability() }
      var row = result
      row["request"] = key
      self.sendData("direct", row)
    }
  }
}
