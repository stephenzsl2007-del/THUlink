import Cocoa
import WebKit

// The official sites run in their own WebKit data store. This
// window intentionally has no script-message bridge to the local interface.
@MainActor final class Portal: NSObject, WKNavigationDelegate, WKUIDelegate, NSWindowDelegate {
  let window = NSWindow(
    contentRect: NSRect(x: 0, y: 0, width: 1060, height: 740),
    styleMask: [.titled, .closable, .resizable], backing: .buffered, defer: false)
  weak var host: Application?
  var parentWindow: NSWindow { host?.window ?? window }
  var silentFile: Bool { host != nil && (kind == "downloadFile" || attachment?.fileName != nil) }
  let web: WKWebView
  let hint = NSTextField(wrappingLabelWithString: "")
  let domain = NSTextField(labelWithString: "")
  let read = NSButton(title: "读取到 THUlink", target: nil, action: nil)
  let calendar = NSButton(title: "进入教学日历", target: nil, action: nil)
  weak var hall: HallSession?
  let home = NSButton(title: "返回入口", target: nil, action: nil)
  let spinner = NSProgressIndicator()
  let cancelDownload = NSButton(title: "取消下载", target: nil, action: nil)
  let transfer = FileTransfer()
  let service: CampusService?
  let item: SchoolItem?
  var attachment: AttachmentTarget?
  var preparingDetail = false
  var onLearnReady: (() -> Void)?
  var onClassroomPortalReady: (() -> Void)?
  var detailIssue = ""
  var composer: SubmissionForm?
  var seatSelection = ""
  var actionStarted = false
  var submissionLocked = false
  let start: URL
  let kind: String
  let role: String
  private(set) var automatic: Bool
  let vpn: Bool
  var backgroundResult: ((String?, Bool) -> Void)?
  var deadline: Timer?
  var settle: Timer?
  let ranges: [[String]]
  let infoPrefix =
    "https://webvpn.tsinghua.edu.cn/https/77726476706e69737468656265737421f9f9479369247b59700f81b9991b2631506205de"
  weak var renewal: SchoolLogin?
  var navigationSerial = 0
  var didTryLogin = false
  var allowKeychainPrompt = false
  var credentialDocument = false
  var acceptedLogin = false
  var awaitingVerification = false
  var loginFailure: SchoolLogin.Issue?
  var resumeVerification = false
  var didOpenHome = false
  var didOpenSSO = false
  var returnedToCalendar = false
  var libraryRedirected = false
  var upgradedSeatReturn = false
  var returnedToRecords = false
  static let roomHome = URL(string: "https://cab.lib.tsinghua.edu.cn/#/ic/home")!
  static let studentCalendar = URL(
    string: "https://learn.tsinghua.edu.cn/f/wlxt/calendar/student/view?websiteShowLanguage=zh_CN")!
  static func studentView(_ url: URL?) -> Bool {
    guard let url, isSchool(url), url.host == studentCalendar.host else { return false }
    return url.path == studentCalendar.path
  }
  var didVisitIdentity = false
  var trustedRoute = true
  var closed = false
  var busy = false
  var didReturn: ((String?) -> Void)?
  static func isSchool(_ url: URL) -> Bool {
    guard let h = url.host?.lowercased(), url.scheme == "https", url.user == nil,
      url.password == nil,
      url.port == nil || url.port == 443
    else { return false }
    return h.hasSuffix(".tsinghua.edu.cn") || h == "tsinghua.edu.cn"
  }
  init(
    _ kind: String, role: String, vpn: Bool, ranges: [[String]], detail: URL? = nil,
    store: WKWebsiteDataStore, automatic: Bool = false, service: CampusService? = nil,
    item: SchoolItem? = nil, attachment: AttachmentTarget? = nil
  ) {
    self.attachment = attachment
    self.item = item
    self.service = service
    self.automatic = automatic
    self.vpn = vpn
    self.kind = kind
    self.ranges = ranges
    self.role = role
    let cfg = WKWebViewConfiguration()
    cfg.websiteDataStore = store
    if #available(macOS 15.2, *) {
      cfg.defaultWebpagePreferences.preferredHTTPSNavigationPolicy = .errorOnFailure
    }
    if automatic {
      // The short-lived calendar view waits for the site's month-change
      // callbacks. Throttled timers can consume the entire sync deadline.
      cfg.preferences.inactiveSchedulingPolicy =
        (kind == "registrar" && Self.studentView(detail)) || service?.key == "classrooms" ? .none : .throttle
    }
    // The Learn site checks for desktop Safari's product suffix. Keep WebKit's
    // own platform and engine fields, and identify this client explicitly.
    if ["learn", "info", "registrar", "seats", "rooms", "identity"].contains(kind)
      || detail?.host == "learn.tsinghua.edu.cn"
      || detail?.host == "info.tsinghua.edu.cn"
    {
      let safari = Bundle(path: "/Applications/Safari.app")
      let version = safari?.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
      cfg.applicationNameForUserAgent = "Version/\(version ?? "17.0") Safari/605.1.15 THUlink/1.9.4"
    }
    web = WKWebView(frame: .zero, configuration: cfg)
    let base = vpn ? infoPrefix : "https://info.tsinghua.edu.cn"
    start =
      detail ?? (kind == "rooms" ? Self.roomHome : nil)
      ?? (kind == "seats" ? URL(string: CampusService.seatRecords) : nil) ?? URL(
        string: kind == "learn"
          ? "https://learn.tsinghua.edu.cn/" : base + "/f/info/gxfw_fg/common/index")!
    super.init()
    transfer.owner = self
    window.isReleasedWhenClosed = false
    window.minSize = NSSize(width: 780, height: 540)
    window.delegate = self
    window.title =
      kind == "learn"
      ? "清华大学网络学堂"
      : kind == "registrar"
        ? "教学日历 · " + (role == "bks" ? "本科生" : "研究生") : kind == "info" ? "清华大学信息门户" : "学校原文"
    let content = window.contentView!
    read.target = self
    read.isEnabled = false
    read.action = #selector(syncData)
    read.bezelStyle = .rounded
    read.bezelColor = NSColor(calibratedRed: 0.39, green: 0.30, blue: 0.80, alpha: 1)
    read.isHidden = !["learn", "info", "registrar", "seats", "rooms"].contains(kind)
    if kind == "identity" { window.title = "清华统一身份认证" }
    if kind == "loginOnly" {
      window.title = "学校认证"
      read.isHidden = false
      read.title = "返回 THUlink"
      read.action = #selector(closePage)
    }
    if let service {
      window.title = service.title
      if !service.routing.isEmpty || service.key == "registration" {
        read.isHidden = false
        read.title = "打开" + service.title
        read.action = #selector(actionPressed)
      }
    }
    if let item {
      window.title = item.title
      if item.mode == "downloadFile" || item.quick {
        read.isHidden = false
        read.title = item.mode == "downloadFile" ? "下载文件" : "快捷提交…"
        read.action = #selector(actionPressed)
      }
    }
    if attachment != nil { read.title = "读取附件" }
    if let name = attachment?.fileName {
      window.title = name
      read.isHidden = false
      read.title = "下载附件"
      read.action = #selector(actionPressed)
    }
    if kind == "rooms" {
      window.title = "图书馆 · 研读间预约"
      home.title = "研读间首页"
    }
    if kind == "seats" {
      window.title = "图书馆 · 我的座位预约"
      home.title = "我的预约"
    }
    cancelDownload.target = self
    cancelDownload.action = #selector(stopTransfer)
    cancelDownload.isHidden = true
    calendar.isHidden = kind != "registrar"
    calendar.target = self
    calendar.action = #selector(openCalendar)
    home.target = self
    home.action = #selector(openHome)
    let reload = NSButton(
      image: NSImage(systemSymbolName: "arrow.clockwise", accessibilityDescription: "刷新")!,
      target: self, action: #selector(retry))
    let back = NSButton(
      image: NSImage(systemSymbolName: "chevron.backward", accessibilityDescription: "返回")!,
      target: self, action: #selector(previous))
    let done = NSButton(title: service == nil ? "关闭" : "返回 THUlink", target: self, action: #selector(closePage))
    spinner.style = .spinning
    spinner.controlSize = .small
    spinner.isDisplayedWhenStopped = false
    domain.font = .monospacedSystemFont(ofSize: 12, weight: .medium)
    domain.setContentHuggingPriority(.defaultLow, for: .horizontal)
    let box = NSStackView(views: service == nil
      ? [back, reload, domain, spinner, home, calendar, read, cancelDownload, done]
      : [done, NSTextField(labelWithString: window.title), back, reload, domain, spinner, home, read, cancelDownload])
    box.spacing = 10
    hint.font = .systemFont(ofSize: 13)
    hint.maximumNumberOfLines = 2
    for v in [box, hint, web] {
      v.translatesAutoresizingMaskIntoConstraints = false
      content.addSubview(v)
    }
    NSLayoutConstraint.activate([
      box.topAnchor.constraint(equalTo: content.topAnchor, constant: 12),
      box.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 15),
      box.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -15),
      hint.topAnchor.constraint(equalTo: box.bottomAnchor, constant: 8),
      hint.leadingAnchor.constraint(equalTo: box.leadingAnchor),
      hint.trailingAnchor.constraint(equalTo: box.trailingAnchor),
      web.leadingAnchor.constraint(equalTo: content.leadingAnchor),
      web.trailingAnchor.constraint(equalTo: content.trailingAnchor),
      web.bottomAnchor.constraint(equalTo: content.bottomAnchor),
      web.topAnchor.constraint(equalTo: hint.bottomAnchor, constant: 12),
    ])
    web.navigationDelegate = self
    web.uiDelegate = self
    window.center()
    #if DEBUG
      if CommandLine.arguments.contains("--check") && CommandLine.arguments.contains("--file-check")
      {
        return
      }
    #endif
    if !automatic { openHome() }
  }
  private func setRefreshDeadline(_ result: @escaping (String?, Bool) -> Void) {
    backgroundResult = result
    deadline?.invalidate()
    deadline = Timer.scheduledTimer(
      timeInterval: preparingDetail ? 15 : (attachment != nil || ["capacity", "spaces"].contains(kind) ? 45 : 120),
      target: self,
      selector: #selector(timeout), userInfo: nil, repeats: false)
  }
  // Only read-only detail windows are reused. Never keep a window that
  // handled an interactive visit, a download, or a sign-in attempt.
  var readyForDetail: Bool {
    guard automatic, closed, kind == "learn", !busy, !web.isLoading,
      renewal == nil, !didTryLogin, !awaitingVerification, detailIssue.isEmpty,
      web.hasOnlySecureContent, !loginExpired, canRead(web.url)
    else { return false }
    return web.url?.path.hasPrefix("/f/wlxt/index/course/student") == true
  }
  func resumeDetail(_ target: AttachmentTarget, completion: @escaping (String?, Bool) -> Void) -> Bool {
    guard target.source == "learn", target.fileName == nil,
      (preparingDetail && !closed) || readyForDetail else { return false }
    let alreadyLoaded = closed
    attachment = target
    preparingDetail = false
    closed = false
    web.navigationDelegate = self
    web.uiDelegate = self
    setRefreshDeadline(completion)
    if alreadyLoaded { syncData() }
    return true
  }
  // Only the scheduler may authorize renewal for an established data source.
  func startRefresh(_ result: @escaping (String?, Bool) -> Void) {
    guard automatic else { return }
    window.contentView?.layoutSubtreeIfNeeded()
    setRefreshDeadline(result)
    switch kind {
    case _ where kind == "learn" || (kind == "registrar" && Self.studentView(start)):
      // Enter through the student dashboard on cold launches as well.
      // pageReady opens the calendar after normal school sign-in.
      web.load(
        URLRequest(
          url: URL(string: "https://learn.tsinghua.edu.cn/f/wlxt/index/course/student/")!,
          cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 35))
    case "registrar": openCalendar()
    default: openHome()
    }
  }
  @objc private func timeout() {
    detailIssue = "timeout"
    finishRefresh(nil)
  }
  func finishRefresh(_ data: String?, login: Bool = false) {
    guard automatic && !closed else { return }
    closed = true
    deadline?.invalidate()
    settle?.invalidate()
    web.navigationDelegate = nil
    web.uiDelegate = nil
    web.stopLoading()
    let action = backgroundResult
    backgroundResult = nil
    action?(data, login)
  }
  // A challenge stays in its original school view. No password, ticket or
  // challenge data is copied into the local dashboard.
  func presentVerification(allowLogin: Bool = false) -> Bool {
    guard closed, let page = web.url, Self.isSchool(page),
      awaitingVerification || (allowLogin && !didTryLogin && Self.isLoginForm(page)),
      page.host == "id.tsinghua.edu.cn", trustedRoute, web.hasOnlySecureContent,
      !web.isLoading
    else { return false }
    automatic = false
    resumeVerification = true
    closed = false
    renewal = nil
    web.navigationDelegate = self
    web.uiDelegate = self
    spinner.stopAnimation(nil)
    read.isEnabled = false
    status("请在清华统一认证页完成登录或验证，返回后 THUlink 会自动继续同步。")
    return true
  }
  private var loginExpired: Bool {
    let pageTitle = web.title?.lowercased() ?? ""
    return ["登录超时", "登录失效", "登录已过期", "session expired", "login timeout"].contains(where: {
      pageTitle.contains($0)
    })
  }
  @objc private func pageReady() {
    guard !closed, !busy, !web.isLoading else { return }
    if preparingDetail {
      finishRefresh(nil)
      return
    }
    if tryRenewal(expired: loginExpired) { return }
    if followLibraryLogin() { return }
    if loginExpired {
      finishRefresh(nil, login: true)
      return
    }
    if kind == "registrar", Self.studentView(start), !returnedToCalendar,
      web.url?.host == start.host, web.url?.path.hasPrefix("/f/wlxt/index/") == true
    {
      returnedToCalendar = true
      openCalendar()
      return
    }
    if canRead(web.url) {
      checkAccessThenRead()
      return
    }
    let host = web.url?.host
    if didTryLogin && host == "id.tsinghua.edu.cn" {
      classifySignIn()
      return
    }
    let path = web.url?.path.lowercased() ?? ""
    finishRefresh(
      nil,
      login: host == "id.tsinghua.edu.cn" || path.contains("/login")
        || host == "learn.tsinghua.edu.cn" && path == "/"
        || kind == "seats" && host == "seat.lib.tsinghua.edu.cn" && path.hasPrefix("/home/"))
  }
  func status(_ message: String, error: Bool = false) {
    hint.textColor = error ? .systemRed : .secondaryLabelColor
    hint.stringValue = message
    if silentFile && !closed {
      if error {
        finishFile(message)
      } else if transfer.task != nil || !actionStarted {
        host?.send("transfer", message)
      }
    }
  }
  func finishFile(_ message: String, login: Bool = false) {
    guard silentFile, !closed else { return }
    let request = attachment?.request
    let app = host
    host?.send("transferEnd", message)
    finishPanel()
    if login, let request { app?.send("attachmentExpired", request) }
  }
  func finishPanel(_ data: String? = nil) {
    guard !closed else { return }
    closed = true
    deadline?.invalidate()
    settle?.invalidate()
    transfer.cancel()
    web.navigationDelegate = nil
    web.uiDelegate = nil
    web.stopLoading()
    let callback = didReturn
    didReturn = nil
    callback?(data)
    if host == nil { window.close() }
  }
  @objc func previous() { if web.canGoBack { web.goBack() } }
  @objc func retry() { if web.url == nil { openHome() } else { web.reload() } }
  @objc func closePage() { if windowShouldClose(parentWindow) { finishPanel() } }
  func showService() {
    guard service != nil, hall != nil, !closed else { return }
    hall = nil
    automatic = false
    spinner.stopAnimation(nil)
  }
  @objc func openHome() {
    actionStarted = false
    if !automatic, item != nil || start.host == "learn.tsinghua.edu.cn", loginExpired {
      web.load(URLRequest(url: URL(string: "https://learn.tsinghua.edu.cn/")!))
      return
    }
    web.load(
      URLRequest(url: start, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 35))
  }
  @objc func openCalendar() {
    if Self.studentView(start) || (!vpn && web.url?.host == "info.tsinghua.edu.cn")
      || Self.studentView(web.url)
    {
      web.load(
        URLRequest(
          url: Self.studentCalendar, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 35
        ))
      return
    }
    let base = start.host == "webvpn.tsinghua.edu.cn" ? infoPrefix : "https://info.tsinghua.edu.cn"
    let suffix = role == "yjs" ? "YJS" : "BKS"
    web.load(
      URLRequest(url: URL(string: base + "/f/info/gxfw_fg/common/cardRoaming/JXRL_" + suffix)!))
  }
  func windowShouldClose(_ sender: NSWindow) -> Bool {
    if composer?.sending == true { return false }
    if transfer.task != nil {
      let alert = NSAlert()
      alert.messageText = "关闭后将取消当前下载"
      alert.addButton(withTitle: "继续下载")
      alert.addButton(withTitle: "取消下载并关闭")
      alert.beginSheetModal(for: parentWindow) { [weak self] result in
        if result == .alertSecondButtonReturn { self?.finishPanel() }
      }
      return false
    }
    return true
  }
  func windowWillClose(_ notification: Notification) {
    if !closed {
      closed = true
      transfer.cancel()
      web.stopLoading()
      didReturn?(nil)
      didReturn = nil
    }
  }
  func webView(
    _ w: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    if action.shouldPerformDownload {
      guard let url = action.request.url, Self.isDownloadURL(url), !automatic, !closed,
        transfer.task == nil
      else {
        decisionHandler(.cancel)
        return
      }
      decisionHandler(.download)
      return
    }
    guard action.targetFrame?.isMainFrame != false else {
      decisionHandler(.allow)
      return
    }
    // Some library SSO deployments still advertise an http return. Cancel
    // before sending and require https for this one official GET. No fallback.
    if !closed, !upgradedSeatReturn, action.targetFrame?.isMainFrame == true,
      action.sourceFrame.isMainFrame,
      action.sourceFrame.securityOrigin.host == "id.tsinghua.edu.cn",
      start.host == "seat.lib.tsinghua.edu.cn",
      let secure = Self.secureSeatReturn(action.request, from: w.url)
    {
      upgradedSeatReturn = true
      decisionHandler(.cancel)
      w.load(
        URLRequest(url: secure, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 25))
      return
    }
    guard let url = action.request.url, Self.isSchool(url) else {
      decisionHandler(.cancel)
      if let hall { hall.fail("entry"); return }
      status("此窗口仅支持清华 HTTPS 页面。校外请用学校 WebVPN 入口。", error: true)
      return
    }
    if renewal != nil {
      if !isRenewalHost(url.host) { trustedRoute = false }
      // Keep the credential form pinned to its exact action. The school's
      // subsequent, separate document may finish SSO back to the service.
      if didTryLogin && action.request.httpMethod == "POST"
        && action.sourceFrame.securityOrigin.host == "id.tsinghua.edu.cn"
        && !Self.allowsIdentityPost(
          url,
          credentialPage: credentialDocument
            || Self.isLoginForm(action.sourceFrame.request.url),
          trusted: trustedRoute && isRenewalHost(url.host))
      {
        loginFailure = .redirect
        decisionHandler(.cancel)
        finishRefresh(nil, login: true)
        return
      }
    }
    decisionHandler(.allow)
  }
  func webView(
    _ w: WKWebView, createWebViewWith cfg: WKWebViewConfiguration, for action: WKNavigationAction,
    windowFeatures: WKWindowFeatures
  ) -> WKWebView? {
    if let u = action.request.url, Self.isSchool(u) { w.load(action.request) }
    return nil
  }
  func webView(
    _ w: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void
  ) {
    guard !closed && !automatic && !silentFile else {
      completionHandler()
      return
    }
    let notice = NSAlert()
    notice.messageText = frame.securityOrigin.host
    notice.informativeText = String(message.prefix(500))
    notice.addButton(withTitle: "好")
    notice.beginSheetModal(for: parentWindow) { _ in completionHandler() }
  }
  func webView(
    _ w: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void
  ) {
    guard !closed && !automatic && !silentFile else {
      completionHandler(false)
      return
    }
    let notice = NSAlert()
    notice.messageText = frame.securityOrigin.host
    notice.informativeText = String(message.prefix(500))
    notice.addButton(withTitle: "确认")
    notice.addButton(withTitle: "取消")
    notice.beginSheetModal(for: parentWindow) { r in completionHandler(r == .alertFirstButtonReturn)
    }
  }
  func webView(_ w: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
    navigationSerial += 1
    settle?.invalidate()
    read.isEnabled = false
    spinner.startAnimation(nil)
    domain.stringValue = w.url?.host ?? ""
    status("正在打开学校页面…")
  }
  func webView(_ w: WKWebView, didCommit navigation: WKNavigation!) {
    domain.stringValue = w.url?.host ?? ""
    hall?.committed()
    if let url = w.url, renewal != nil {
      if !isRenewalHost(url.host) || !Self.isSchool(url) { trustedRoute = false }
      if didTryLogin { credentialDocument = Self.isLoginForm(url) }
    }
  }
  func canRead(_ url: URL?) -> Bool {
    guard let url, Self.isSchool(url) else { return false }
    switch kind {
    case "learn": return url.host == "learn.tsinghua.edu.cn" && url.path.hasPrefix("/f/wlxt/")
    case "rooms":
      return url.host == "cab.lib.tsinghua.edu.cn" && url.path == "/"
        && !((url.fragment ?? "").hasPrefix("/error"))
    case "seats":
      return url.host == "seat.lib.tsinghua.edu.cn"
        && (url.path == "/user/index/book" || url.path.hasPrefix("/user/index/book/"))
    case "capacity", "spaces":
      return url.host == "seat.lib.tsinghua.edu.cn" && url.path.hasPrefix("/home/web/")
    case "info": return url.host == "info.tsinghua.edu.cn" && url.path.hasPrefix("/f/info/")
    case "registrar":
      return Self.studentView(url) || url.host == "zhjw.cic.tsinghua.edu.cn"
        || (url.host == "webvpn.tsinghua.edu.cn" && url.path.contains("/jxmh"))
    default: return false
    }
  }
  func webView(_ w: WKWebView, didFinish navigation: WKNavigation!) {
    domain.stringValue = w.url?.host ?? ""
    if let hall { hall.landed(); return }
    guard !busy else { return }
    if resumeVerification && followLibraryLogin() { return }
    if resumeVerification && !loginExpired && canRead(w.url) {
      if kind == "registrar", Self.studentView(start), !Self.studentView(w.url) {
        openCalendar()
      } else {
        syncData()
      }
      return
    }
    if resumeVerification, kind == "registrar", Self.studentView(start), !returnedToCalendar,
      w.url?.host == start.host, w.url?.path.hasPrefix("/f/wlxt/index/") == true
    {
      returnedToCalendar = true
      openCalendar()
      return
    }
    if automatic {
      settle?.invalidate()
      if preparingDetail || (attachment != nil && canRead(w.url) && !loginExpired) {
        if !w.isLoading {
          pageReady()
          return
        }
      }
      settle = Timer.scheduledTimer(
        timeInterval: canRead(w.url) ? 0.6 : 2.5, target: self, selector: #selector(pageReady),
        userInfo: nil, repeats: false)
      return
    }
    read.isEnabled = !loginExpired && canRead(w.url)
    spinner.stopAnimation(nil)
    if silentFile
      && (loginExpired || w.url?.host != start.host
        || w.url?.path.hasPrefix(kind == "info" ? "/f/info/" : "/f/wlxt/") != true)
    {
      let expired = loginExpired || w.url?.host == "id.tsinghua.edu.cn"
        || w.url?.path.contains("/login") == true || w.url?.path == "/"
      finishFile(expired ? "登录已过期，已暂停下载。" : "学校页面未准备好，请稍后再试。", login: expired)
      return
    }
    if kind == "identity" {
      status("这是 THUlink 使用的学校登录环境。如需管理可信设备，请在学校的「多因子认证」中自行确认。")
      return
    }
    if kind == "loginOnly" {
      read.isEnabled = true
      status("请在学校网站完成认证后点「返回 THUlink」。不会自动提交或预约，请回到 THUlink 再次核对。")
      return
    }
    if loginExpired {
      if item != nil { home.title = "登录学堂" }
      status("学校登录状态已过期，请点击「" + home.title + "」重新登录。", error: true)
      return
    }
    if item != nil { home.title = "返回入口" }
    if kind == "rooms" {
      status("在研读间系统完成统一认证后，点击「读取到 THUlink」获取未来七天的预约。")
      return
    }
    if kind == "seats" || item != nil || service != nil || attachment != nil {
      pageActions()
      return
    }
    switch kind {
    case "learn":
      if read.isEnabled {
        status("已进入网络学堂。点击「读取到 THUlink」同步本学期课程、作业、公告、资料、讨论、答疑和进行中的问卷。")
      } else if w.url?.host == "id.tsinghua.edu.cn" {
        status("请在清华统一身份认证页面完成登录。返回网络学堂学生首页后即可读取。")
      } else {
        status("请先点网络学堂页面右上角的「登录」。进入学生课程首页后，「读取到 THUlink」将可用。")
      }
    case "info": status("请先登录信息门户，在个人首页点击「读取到 THUlink」，获取校园通知和门户公布的办事时间。")
    case "registrar":
      if read.isEnabled {
        status("已进入教学日历。点击「读取到 THUlink」读取所选日期的安排，确认后保存。")
      } else if Self.studentView(start) {
        status("请在网络学堂完成登录，再点击「进入教学日历」。")
      } else {
        status("登录信息门户后点击「进入教学日历」，也可从门户打开「教学日历」。")
      }
    default: status("当前是学校官网，页面上的操作会直接作用于学校系统。")
    }
  }
  func failed(_ error: Error) {
    let issue = error as NSError
    guard issue.code != NSURLErrorCancelled,
      !(issue.domain == "WebKitErrorDomain" && issue.code == 102)
    else { return }
    if let hall { hall.fail("network"); return }
    if automatic {
      finishRefresh(nil, login: didTryLogin && !acceptedLogin)
      return
    }
    spinner.stopAnimation(nil)
    status("学校页面未能加载，请检查网络后点刷新。部分服务需要接入校园网或通过应用内 WebVPN 访问。", error: true)
  }
  func webView(
    _ w: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error
  ) { failed(error) }
  func webView(_ w: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    failed(error)
  }
  @objc func syncData() {
    guard !busy, let url = web.url, Self.isSchool(url),
      let file = Bundle.main.url(forResource: "reader", withExtension: "js"),
      let source = try? String(contentsOf: file, encoding: .utf8)
    else { return }
    guard !loginExpired, canRead(url) else {
      status(kind == "registrar" ? "请先打开教务系统的教学日历再读取。" : "请登录并进入学生首页后再试。", error: true)
      return
    }
    busy = true
    read.isEnabled = false
    spinner.startAnimation(nil)
    if automatic && kind == "learn" && attachment == nil && web.hasOnlySecureContent {
      onLearnReady?()
      onLearnReady = nil
    }
    status(attachment == nil ? "正在从学校读取，请留在当前页面。关闭此窗口可取消本次同步。" : "正在读取当前条目的附件，完成后会返回详情。")
    let serial = navigationSerial
    // A classroom read does not depend on notices or their attachment lists.
    // Confirm the normal signed-in page without delaying the INFO sync.
    if automatic, kind == "info", attachment == nil, let signal = onClassroomPortalReady,
      trustedRoute, web.hasOnlySecureContent
    {
      web.callAsyncJavaScript(Self.signedInView, arguments: [:], in: nil, in: .defaultClient) {
        [weak self] result in
        guard let self, !self.closed, self.navigationSerial == serial, !self.web.isLoading,
          self.web.url == url, (try? result.get() as? Bool) == true else { return }
        self.onClassroomPortalReady = nil
        signal()
      }
    }
    if kind == "registrar", Self.studentView(url),
      let codeURL = Bundle.main.url(forResource: "learn-calendar", withExtension: "js"),
      let code = try? String(contentsOf: codeURL, encoding: .utf8)
    {
      status("正在按月读取课表、校历、调课和考试，完成后会返回原月份。请先不要切换页面。")
      web.callAsyncJavaScript(
        code + "\nreturn await readCalendarView(windows);",
        arguments: ["windows": ranges], in: nil, in: .page
      ) { [weak self] result in
        guard let self, !self.closed else { return }
        guard serial == self.navigationSerial, Self.studentView(self.web.url) else {
          self.interruptedRead()
          return
        }
        let months = try? result.get() as? String
        self.runReader(source, serial: serial, months: months)
      }
    } else {
      runReader(source, serial: serial)
    }
  }
  private func interruptedRead() {
    busy = false
    spinner.stopAnimation(nil)
    if automatic {
      if !web.isLoading { pageReady() }
      return
    }
    read.isEnabled = !web.isLoading && !loginExpired && canRead(web.url)
    status("页面已切换，读取已停止。原有数据未变，请在目标页面重试。", error: true)
  }
  private func runReader(_ source: String, serial: Int, months: String? = nil) {
    let script =
      source + """

        try { return JSON.stringify(await readSchool(kind,role,windows,attachmentSpec,learnCalendar)) }
        catch (e) { return JSON.stringify({requiresLogin:e.requiresLogin===true,
          issue:e.name==='TimeoutError'?'timeout':e.issue||'network',
          error:/[\\u4e00-\\u9fa5]/.test(e.message)?e.message:'学校接口暂时不可用，请检查登录与网络后重试。'}) }
        """
    web.callAsyncJavaScript(
      script,
      arguments: [
        "kind": kind, "role": role, "windows": ranges,
        "attachmentSpec": attachment?.fields as Any? ?? NSNull(),
        "learnCalendar": months as Any? ?? NSNull(),
      ], in: nil,
      in: .defaultClient
    ) { [weak self] result in
      guard let self = self, !self.closed else { return }
      guard serial == self.navigationSerial else {
        self.interruptedRead()
        return
      }
      self.spinner.stopAnimation(nil)
      self.busy = false
      self.read.isEnabled = self.canRead(self.web.url)
      guard case .success(let any) = result, let string = any as? String,
        var obj = (try? JSONSerialization.jsonObject(with: Data(string.utf8))) as? [String: Any]
      else {
        if self.automatic {
          self.finishRefresh(nil)
          return
        }
        self.status("页面切换或读取中断，未覆盖旧数据。请停留在已登录的学校首页并重试。", error: true)
        return
      }
      if let msg = obj["error"] as? String {
        self.detailIssue = obj["issue"] as? String ?? ""
        if self.automatic {
          let expired = obj["requiresLogin"] as? Bool == true
          if expired && (self.followLibraryLogin(expired: true) || self.tryRenewal(expired: true)) {
            return
          }
          self.finishRefresh(nil, login: expired)
          return
        }
        if obj["requiresLogin"] as? Bool == true && self.followLibraryLogin(expired: true) {
          return
        }
        self.status(msg, error: true)
        return
      }
      guard obj["source"] as? String == self.kind else {
        self.finishRefresh(nil)
        return
      }
      if self.kind == "registrar" {
        obj["vpn"] = self.vpn && !Self.studentView(self.web.url)
        obj["requestedRanges"] = self.ranges
      }
      let output =
        (try? JSONSerialization.data(withJSONObject: obj)).flatMap {
          String(data: $0, encoding: .utf8)
        } ?? string
      if self.automatic {
        self.finishRefresh(output)
        return
      }
      self.finishPanel(output)
    }
  }
}
