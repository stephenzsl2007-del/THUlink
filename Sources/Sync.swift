import Cocoa
import WebKit

// This scheduler lives in the app process. A native timer wakes the local
// dashboard, which computes due sources from the last successful import.
@MainActor final class SyncManager: NSObject {
  unowned let app: Application
  let testing: Bool
  let preferences: UserDefaults
  let profile: UUID
  private var interval: Int
  private(set) var remember: Bool
  var configuringLogin = false
  lazy var schoolLogin = SchoolLogin(preferences)
  private var timer: Timer?
  private var status: NSStatusItem?
  private let stateLabel = NSMenuItem(title: "等待同步", action: nil, keyEquivalent: "")
  private var pending = [[String: Any]]()
  private var current: Portal?
  private var offerLogin = false
  private(set) var verification: Portal?
  private var promptUntil = Date.distantPast

  func clearRenewalUI() {
    verification = nil
    promptUntil = .distantPast
  }
  // Only a user-initiated recovery from the local dashboard may show
  // the system Keychain prompt. Background timers never do.
  func retryLogin() {
    guard allowsLoginChange, remember, [.locked, .paused].contains(schoolLogin.status) else {
      return
    }
    cancel()
    clearRenewalUI()
    schoolLogin.resume()
    promptUntil = Date().addingTimeInterval(30)
    publishLogin(retry: true)
  }
  func continueVerification() {
    guard allowsLoginChange, remember else { return }
    let panel = verification
    clearRenewalUI()
    publishLogin()
    guard let panel, panel.presentVerification() else {
      app.send("message", "学校验证页面已过期，请从对应来源重新登录。")
      return
    }
    let source = panel.kind
    app.present(panel, afterLogin: { [weak self] data in
      guard let self else { return }
      if let data {
        self.readManually(source)
        self.app.send("verifiedSource", data)
      } else {
        self.publishLogin()
        self.app.send("message", "尚未完成学校验证，已保留本机数据。")
      }
    })
  }
  func readManually(_ source: String) {
    if schoolLogin.confirmed(source) {
      clearRenewalUI()
      publishLogin()
    }
  }
  private func holdVerification(_ job: Portal) {
    verification = job
    DispatchQueue.main.asyncAfter(deadline: .now() + 300) { [weak self, weak job] in
      guard let self, let job, self.verification === job else { return }
      self.verification = nil
      self.publishLogin()
    }
  }
  private var activeSources = false
  private var clearingData = false
  var clearing: Bool { clearingData || configuringLogin }
  private(set) var store: WKWebsiteDataStore
  var testingSchedule: Bool {
    #if DEBUG
      return testing && CommandLine.arguments.contains("--refresh-check")
    #else
      return false
    #endif
  }
  var keepRunning: Bool { interval > 0 && activeSources && (!testing || testingSchedule) }
  static let frequencies = [0, 15, 30, 60, 180]

  init(app: Application, testing: Bool) {
    self.app = app
    self.testing = testing
    let id = testing ? UUID() : UUID(uuidString: "DB635F03-6645-46BF-A3E9-AF1651CFFC1E")!
    profile = id
    let prefs =
      testing ? UserDefaults(suiteName: "QingXu.Tests." + id.uuidString)! : UserDefaults.standard
    preferences = prefs
    prefs.register(defaults: ["refreshMinutes": 30, "rememberSchool": true])
    let value = prefs.integer(forKey: "refreshMinutes")
    interval = Self.frequencies.contains(value) ? value : 30
    remember = prefs.bool(forKey: "rememberSchool")
    store = remember ? WKWebsiteDataStore(forIdentifier: id) : .nonPersistent()
    super.init()
    if !testing {
      NSWorkspace.shared.notificationCenter.addObserver(
        self, selector: #selector(checkTime), name: NSWorkspace.didWakeNotification, object: nil)
      NotificationCenter.default.addObserver(
        self, selector: #selector(checkTime), name: NSApplication.didBecomeActiveNotification,
        object: nil)
    }
  }
  func settings() {
    app.sendData(
      "preferences",
      [
        "minutes": interval, "remember": remember, "login": schoolLogin.status.rawValue,
        "issue": schoolLogin.issue?.rawValue ?? "", "pending": schoolLogin.pendingSource ?? "",
        "verification": verification?.kind ?? "",
      ])
  }
  func updateStatus(_ label: String, hasSources: Bool) {
    activeSources = hasSources
    stateLabel.title = label
    if keepRunning && status == nil {
      let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
      if let logo = NSImage(contentsOf: app.root.appendingPathComponent("status-cards.svg")) {
        logo.isTemplate = false  // Keep the menu bar artwork white in either system appearance.
        logo.accessibilityDescription = "THUlink"
        item.button?.image = logo
      } else {
        item.button?.title = "T"
      }
      let menu = NSMenu()
      menu.addItem(stateLabel)
      menu.addItem(.separator())
      for (name, action) in [
        ("打开 THUlink", #selector(show)), ("立即同步", #selector(refresh)), ("数据与设置…", #selector(configure)),
        ("退出 THUlink", #selector(quitApp)),
      ] {
        menu.addItem(withTitle: name, action: action, keyEquivalent: "").target = self
      }
      item.menu = menu
      status = item
      let clock = Timer(
        timeInterval: testingSchedule ? 1 : 60, target: self, selector: #selector(checkTime),
        userInfo: nil, repeats: true
      )
      clock.tolerance = testingSchedule ? 0 : 5
      RunLoop.main.add(clock, forMode: .common)
      timer = clock
    }
    status?.button?.toolTip = "THUlink · " + label
    if !keepRunning {
      timer?.invalidate()
      timer = nil
      if let item = status {
        item.menu?.removeAllItems()
        NSStatusBar.system.removeStatusItem(item)
        status = nil
      }
    }
  }
  @objc func show() {
    app.window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
  }
  @objc private func refresh() {
    guard app.portal == nil && app.operation == nil && !clearing && current == nil else { return }
    app.send("refreshNow")
  }
  @objc private func configure() {
    show()
    app.settings()
  }
  @objc private func quitApp() { NSApp.terminate(nil) }
  @objc func checkTime() {
    guard keepRunning, !clearing, current == nil, app.portal == nil, app.operation == nil else {
      return
    }
    app.send("tick")
  }
  func setInterval(_ n: Int) {
    guard Self.frequencies.contains(n) else { return }
    interval = n
    preferences.set(n, forKey: "refreshMinutes")
    if n == 0 { cancel() }
    settings()
  }
  func cancel() {
    offerLogin = false
    pending.removeAll()
    if let job = current {
      current = nil
      job.backgroundResult = nil
      job.finishRefresh(nil)
      app.send("syncStopped")
      publishLogin()
    }
  }
  func resetSession(rememberChoice: Bool? = nil, erase: Bool = false) {
    guard !clearing, app.portal == nil else { return }
    clearingData = true
    clearRenewalUI()
    app.dropRoomReader()
    app.workFile = nil
    app.onlineSeats.removeAll()
    app.handledCommands.removeAll()
    app.cancelAttachments()
    app.endHall()
    app.dropLearnReader()
    cancel()
    if let choice = rememberChoice {
      remember = choice
      preferences.set(choice, forKey: "rememberSchool")
    }
    Task { @MainActor in
      let removed = await schoolLogin.remove()
      clearSites(erase: erase, removed: removed)
    }
  }
  private func clearSites(erase: Bool, removed: Bool) {
    let previous = store
    // Store is private to this app and never shared with Safari. Deleting
    // website data is asynchronous. Block new connections until it finishes.
    previous.removeData(
      ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast
    ) { [weak self] in
      guard let self else { return }
      self.store =
        self.remember ? WKWebsiteDataStore(forIdentifier: self.profile) : .nonPersistent()
      self.clearingData = false
      self.settings()
      self.app.send(erase ? "erased" : "loggedOut")
      if !removed {
        self.app.send("message", "已退出且停用续登。钥匙串删除失败，请在「数据与设置」中重试删除。")
      }
    }
  }
  func start(_ plans: [[String: Any]], forced: Bool, connect: Bool = false) {
    guard !testing || testingSchedule, !clearing, current == nil, app.portal == nil,
      app.operation == nil, app.window.attachedSheet == nil,
      forced || interval > 0
    else {
      if current == nil { app.send("syncStopped") }
      return
    }
    offerLogin = connect && forced && app.window.isVisible
    var seen = Set<String>()
    pending = plans.filter { entry in
      guard let source = entry["source"] as? String,
        SchoolLogin.sources.contains(source),
        seen.insert(source).inserted
      else { return false }
      if source != "registrar" { return true }
      guard let windows = entry["ranges"] as? [[String]], (1...10).contains(windows.count) else {
        return false
      }
      return windows.allSatisfy {
        $0.count == 2
          && $0.allSatisfy {
            $0.range(of: "^\\d{4}-\\d\\d-\\d\\d$", options: .regularExpression) != nil
          }
      }
    }
    if !forced { promptUntil = .distantPast }
    if let first = schoolLogin.pendingSource,
      let index = pending.firstIndex(where: { $0["source"] as? String == first })
    {
      let job = pending.remove(at: index)
      pending.insert(job, at: 0)
    }
    next()
  }
  private func next() {
    guard !pending.isEmpty else {
      promptUntil = .distantPast
      app.send("syncFinished")
      return
    }
    let plan = pending.removeFirst()
    let source = plan["source"] as! String
    let job = Portal(
      source, role: plan["role"] as? String == "yjs" ? "yjs" : "bks",
      vpn: source == "registrar" && (plan["vpn"] as? Bool ?? true),
      ranges: plan["ranges"] as? [[String]] ?? [],
      detail: source == "registrar" && plan["learnCalendar"] as? Bool == true
        ? Portal.studentCalendar : nil,
      store: store, automatic: true)
    let library = source == "seats" || source == "rooms"
    if !library || plan["unified"] as? Bool == true {
      // With no saved password the same profile can still use normal SSO.
      if remember || offerLogin { job.renewal = schoolLogin }
      job.allowKeychainPrompt =
        remember && promptUntil > Date() && NSApp.isActive && app.window.isVisible
    }
    current = job
    if source == "learn" {
      job.onLearnReady = { [weak self, weak job] in
        guard let self, let job, self.current === job, !self.clearing else { return }
        self.app.send("learnReady")
      }
    } else if source == "info", let hall = app.hall, hall.service.key == "classrooms" {
      job.onClassroomPortalReady = { [weak self, weak job, weak hall] in
        guard let self, let job, let hall, self.app.hall === hall,
          self.current === job, !self.clearing else { return }
        self.app.send("classroomPortalReady", hall.id)
      }
    }
    app.send("syncing", source)
    job.startRefresh { [weak self, weak job] result, login in
      guard let self, let job, self.current === job else { return }
      self.current = nil
      let hasRenewal = job.renewal != nil
      if self.offerLogin, login, result == nil, self.app.window.isVisible,
        job.presentVerification(allowLogin: true)
      {
        // Finish the initial sign-in in this very WebView, then keep going
        // through the remaining sources. Never prompt once per service.
        self.offerLogin = false
        self.promptUntil = .distantPast
        self.app.present(
          job,
          afterLogin: { [weak self] data in
            guard let self else { return }
            if let data {
              self.readManually(source)
              self.app.send("synced", data)
            } else {
              self.app.send("needLogin", source)
              self.pending.removeAll()
              self.publishLogin()
            }
            self.next()
          })
        return
      }
      if hasRenewal {
        if job.didVisitIdentity { self.promptUntil = .distantPast }
        if result != nil {
          self.schoolLogin.confirmed(source)
        } else if job.didTryLogin && !job.acceptedLogin {
          self.schoolLogin.stopped(job.loginFailure ?? .interrupted, source: source)
          if job.awaitingVerification { self.holdVerification(job) }
        }
        if self.schoolLogin.status != .paused { self.verification = nil }
        self.publishLogin()
      }
      if let result {
        self.app.send("synced", result)
      } else {
        self.app.send(
          login || (job.didTryLogin && !job.acceptedLogin) ? "needLogin" : "syncFailed", source)
      }
      self.next()
    }
  }
}
