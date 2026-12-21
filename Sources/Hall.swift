import Cocoa
import WebKit

// One read at a time. The provider has the normal school website
// store, never the dashboard's script-message handler or local filesystem.
@MainActor final class HallSession {
  weak var app: Application?
  let panel: Portal
  let service: CampusService
  let id: String
  private var request: String
  private var waiting = true
  private var routed = false
  private var deadline: Timer?
  private var step = "list"
  private var args: [String: Int] = [:]
  private var lastPage: Int?
  private var handledPage: Int?
  private var phase = ""
  private var current: Bool { app?.hall === self && !panel.closed }
  static let script: String? = {
    guard let file = Bundle.main.url(forResource: "hall-reader", withExtension: "js") else { return nil }
    return try? String(contentsOf: file, encoding: .utf8)
  }()

  init(_ service: CampusService, role: String, id: String, request: String, app: Application, vpn: Bool) {
    self.app = app
    self.service = service
    self.id = id
    self.request = request
    let entry = vpn ? service.vpnEntry(role) : nil
    routed = entry != nil
    panel = Portal("service", role: role, vpn: entry != nil, ranges: [], detail: entry ?? service.link,
      store: app.store, automatic: true, service: service)
    panel.hall = self
  }

  func start(week: Int? = nil) {
    if service.key == "classrooms", let week, (1...60).contains(week) { args["week"] = week }
    arm()
    panel.window.contentView?.layoutSubtreeIfNeeded()
    panel.openHome()
  }

  private func arm() {
    deadline?.invalidate()
    deadline = Timer.scheduledTimer(withTimeInterval: 24, repeats: false) { [weak self] _ in
      Task { @MainActor in self?.fail("timeout") }
    }
  }

  func stop() {
    deadline?.invalidate()
    panel.hall = nil
    panel.finishRefresh(nil)
  }

  func fail(_ reason: String) { deliver(["issue": reason]) }
  private func deliver(_ result: [String: Any]) {
    guard current, waiting else { return }
    deadline?.invalidate()
    waiting = false
    if result["issue"] == nil { lastPage = panel.navigationSerial }
    app?.sendData("hallResult", ["id": id, "request": request, "result": result])
  }

  // A delay loading a logo or stylesheet must not hold up a complete table.
  // Only use ready, known classroom/portal documents. didFinish remains the
  // fallback and both paths claim the same navigation exactly once.
  func committed() {
    guard current, waiting, service.key == "classrooms",
      let url = panel.web.url, Portal.isSchool(url) else { return }
    let portal = url.host == "info.tsinghua.edu.cn" && url.path.hasPrefix("/f/info/")
    let classroom = routed && (url.host == "zhjw.cic.tsinghua.edu.cn" || panel.vpn && url.host == "webvpn.tsinghua.edu.cn")
      && (url.lastPathComponent == "portal3rd.do" || url.lastPathComponent == "pk.classroomctrl.do")
    guard portal || classroom else { return }
    let serial = panel.navigationSerial
    let sent = request
    panel.web.callAsyncJavaScript(
      """
      if (document.readyState==='loading') {
        await new Promise(done=>document.addEventListener('DOMContentLoaded',done,{once:true}));
      }
      if (!document.body || document.querySelector('input[type=password]')) return false;
      if (portal) return !!document.querySelector('meta[name="_csrf"],input[name="_csrf"]');
      return !!document.querySelector('select') && !!document.querySelector('table tr');
      """,
      arguments: ["portal": portal], in: nil, in: .defaultClient
    ) { [weak self] result in
      guard let self, self.current, self.waiting, self.request == sent,
        self.panel.navigationSerial == serial, self.panel.web.url == url,
        case .success(let ready) = result, ready as? Bool == true else { return }
      self.landed()
    }
  }

  private func progress(_ stage: String) {
    guard service.key == "classrooms", phase != stage else { return }
    phase = stage
    app?.sendData("hallProgress", ["id": id, "request": request, "stage": stage])
  }

  func landed() {
    guard current, waiting, let url = panel.web.url, Portal.isSchool(url) else { return }
    guard handledPage != panel.navigationSerial else { return }
    handledPage = panel.navigationSerial
    panel.spinner.stopAnimation(nil)
    if url.host == "id.tsinghua.edu.cn" || url.path.lowercased().contains("/login")
      || (panel.vpn && url.host == "webvpn.tsinghua.edu.cn" && !url.path.hasPrefix("/http")) {
      fail(routed ? "verify" : "login")
      return
    }
    if url.host == "info.tsinghua.edu.cn" {
      guard url.path.hasPrefix("/f/info/") else { fail("login"); return }
      let route = service.route(role: panel.role)
      guard !routed, !route.isEmpty, let action = Portal.actionSource else {
        fail("entry")
        return
      }
      routed = true
      progress("route")
      let serial = panel.navigationSerial
      panel.web.callAsyncJavaScript(
        action + "\nreturn await schoolAction('service',{service:route})",
        arguments: ["route": route], in: nil, in: .defaultClient
      ) { [weak self] result in
        guard let self, self.current, self.waiting, self.panel.navigationSerial == serial else { return }
        guard case .success(let response) = result, let state = response as? String else {
          if !self.panel.web.isLoading { self.fail("entry") }
          return
        }
        switch state {
        case "opening": break
        case "login": self.fail("login")
        case "missingRoute": self.fail("catalog")
        default: self.fail("entry")
        }
      }
      return
    }
    guard routed || service.key == "academic" else { fail("entry"); return }
    progress(args["searched"] == 1 ? "table" : "search")
    read()
  }

  private func read() {
    guard let script = Self.script, let url = panel.web.url, Portal.isSchool(url) else {
      fail("entry")
      return
    }
    let serial = panel.navigationSerial
    let sent = request
    let input = args
    if service.key == "classrooms" { args["searched"] = 1 }
    panel.web.callAsyncJavaScript(
      script + "\nreturn await readServicePage(key,role,step,options)",
      arguments: ["key": service.key, "role": panel.role, "step": step, "options": input],
      in: nil, in: .defaultClient
    ) { [weak self] result in
      guard let self, self.current, self.waiting, self.request == sent,
        serial == self.panel.navigationSerial else { return }
      if case .failure = result, self.service.key == "classrooms", self.panel.web.isLoading { return }
      guard case .success(let value) = result, let data = value as? [String: Any],
        let json = try? JSONSerialization.data(withJSONObject: data), json.count <= 1_500_000
      else { self.fail("format"); return }
      if data["issue"] as? String == "login" { self.fail("verify") }
      else { self.deliver(data) }
    }
  }

  func next(_ operation: String, request: String, options: [String: Int]) {
    guard current, !waiting else { return }
    self.request = request
    waiting = true
    guard lastPage == panel.navigationSerial, service.key == "classrooms" || !panel.web.isLoading else { fail("expired"); return }
    guard (service.key == "classrooms" && operation == "building")
      || (service.key == "invoice" && operation == "page") else { fail("entry"); return }
    args = options.filter { ["index", "week", "page", "reload"].contains($0.key) }
    step = operation
    progress("search")
    arm()
    read()
  }

  // Explicit requests for login, a questionnaire or a source article switch
  // this very same school view into interactive mode. Never post a form here.
  func show(_ index: Int?) {
    guard let app, current, !waiting, app.portal == nil, app.operation == nil else { return }
    if let index {
      guard index >= 0, index < 1000, ["evaluation","academic"].contains(service.key),
        lastPage == panel.navigationSerial, !panel.web.isLoading else {
        app.send("message", "学校页面已更新，请重新查询。")
        return
      }
    }
    let sid = id
    deadline?.invalidate()
    app.hall = nil
    panel.showService()
    app.present(panel, afterLogin: { [weak app] _ in app?.send("hallReturn", sid) })
    if let index {
      // The selected URL never leaves the school's isolated content world.
      panel.web.callAsyncJavaScript(
        """
        const item = globalThis.thulinkHallLinks?.[index];
        if (!item || item.key !== key || item.origin !== location.origin) return false;
        location.assign(item.href);
        return true;
        """, arguments: ["key": service.key, "index": index], in: nil, in: .defaultClient
      ) { [weak panel] result in
        if case .success(let value) = result, value as? Bool == false {
          panel?.status("入口已经更新，请返回后重新查询。", error: true)
        }
      }
    } else if panel.web.url == nil {
      panel.openHome()
    } else {
      panel.pageActions()
    }
  }
}

@MainActor extension Application {
  func endHall() {
    hall?.stop()
    hall = nil
  }
  func hallRequest(_ key: String, _ body: [String: Any]) {
    guard let target = CampusService.service(key), target.canQuery,
      let id = body["id"] as? String, UUID(uuidString: id) != nil,
      let request = body["request"] as? String, UUID(uuidString: request) != nil,
      let action = body["step"] as? String else { return }
    guard portal == nil, operation == nil, !sync.clearing else {
      sendData("hallResult", ["id": id, "request": request, "result": ["issue": "busy"]])
      return
    }
    let numbers = body["options"] as? [String: Int] ?? [:]
    switch action {
    case "list":
      endHall()
      let role = body["role"] as? String == "yjs" ? "yjs" : "bks"
      hall = HallSession(target, role: role, id: id, request: request, app: self, vpn: body["vpn"] as? Bool == true)
      hall?.start(week: numbers["week"])
    case "page", "building", "follow", "site":
      guard let hall, hall.id == id, hall.service.key == key else {
        sendData("hallResult", ["id": id, "request": request, "result": ["issue": "expired"]])
        return
      }
      if action == "site" { hall.show(nil) }
      else if action == "follow" { hall.show(numbers["index"] ?? -1) }
      else { hall.next(action, request: request, options: numbers) }
    default: break
    }
  }
}
