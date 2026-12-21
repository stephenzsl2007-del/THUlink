import Cocoa
import WebKit

// The local view requests keys, never arbitrary URLs. Only the title, grouping,
// and type of each service are published to it.
struct CampusService {
  let key: String
  let title: String
  let subtitle: String
  let category: String
  let icon: String
  let link: URL
  let routing: String
  static let info = "https://info.tsinghua.edu.cn/f/info/gxfw_fg/common/index"
  static let seatHome = "https://seat.lib.tsinghua.edu.cn/home/web/f_second"
  static let seatRecords = "https://seat.lib.tsinghua.edu.cn/user/index/book"
  static let branches = ["35", "64", "89", "6", "19", "29"]
  init(
    _ key: String, _ title: String, _ subtitle: String, _ category: String, _ icon: String,
    _ url: String = CampusService.info, route: String = ""
  ) {
    self.key = key
    self.title = title
    self.subtitle = subtitle
    self.category = category
    self.icon = icon
    self.link = URL(string: url)!
    self.routing = route
  }
  static let all: [CampusService] = [
    .init("info", "信息门户", "个人首页与全部应用", "综合", "portal"),
    .init(
      "office", "在线服务系统", "TsinghuaOS · 申请与办件进度", "综合", "grid", "https://thos.tsinghua.edu.cn/"),
    .init("learn", "网络学堂", "课程主页与教学活动", "教学", "learn", "https://learn.tsinghua.edu.cn/"),
    .init("registration", "选课系统", "选课时间、提醒与选退课", "教学", "courses"),
    .init(
      "transcript", "成绩查询", "按学期查看课程、学分与成绩", "教学", "chart", route: "B7EF0ADF9406335AD7905B30CD7B49B1"),
    .init(
      "evaluation", "教学评估", "评教进度与课程问卷", "教学", "task", route: "0D8B99BA23FD2BA22428D9C8AA0AB508"),
    .init(
      "classrooms", "空闲教室", "按楼、日期和时段找空教室", "教学", "building",
      route: "40470BB47E0849E9EF717983490BC964"),
    .init(
      "year", "学校校历", "学期安排与节假日", "教学", "calendar", "https://www.tsinghua.edu.cn/zjqh/syxx/qhxl.htm"
    ),
    .init("academic", "教务处", "教务通知与办事指南", "教学", "notes", "https://www.tsinghua.edu.cn/jwc/dfasdf/ywbl.htm"),
    .init("seat", "座位预约", "到馆选座与预约规则", "图书馆", "chair", seatHome),
    .init("record", "座位预约记录", "核对座位与取消预约", "图书馆", "clock", seatRecords),
    .init(
      "room", "研读间预约", "选择单人研读间、日期与时段", "图书馆", "building",
      "https://cab.lib.tsinghua.edu.cn/#/ic/home"
    ),
    .init(
      "entry", "入馆预约", "查看入馆条件与可约日期", "图书馆", "calendar",
      "https://seat.lib.tsinghua.edu.cn/home/book/index"),
    .init("library", "馆藏检索", "图书、期刊与数据库", "图书馆", "book", "https://lib.tsinghua.edu.cn/"),
    .init(
      "loans", "我的图书馆", "借阅记录、续借与预约书", "图书馆", "files",
      "https://discover.lib.tsinghua.edu.cn/ulink/hs/redirect/zh"),
    .init(
      "reserve", "课程教参", "课程指定阅读与教材", "图书馆", "courses",
      "https://lib.tsinghua.edu.cn/index/rmfw/jcfw.htm"),
    .init(
      "sport", "体育场馆预约", "查看场地与可用时间", "生活", "sport",
      "https://www.sports.tsinghua.edu.cn/venue/index.html#/home"),
    .init("card", "校园卡", "卡务与消费查询", "生活", "card", "https://card.tsinghua.edu.cn/"),
    .init(
      "fitness", "体测成绩", "查看个人体质测试结果", "生活", "chart", route: "8BF4F9A706589060488B6B6179E462E5"),
    .init("invoice", "电子发票", "查询校内个人票据", "生活", "files", route: "625B81A7A9D148B01DA59185CC4074E1"),
    .init("student", "学生服务", "学生活动与校园资源", "生活", "home", "https://student.tsinghua.edu.cn/"),
    .init("email", "学生邮箱", "学校邮件与通讯录", "网络", "mail", "https://mails.tsinghua.edu.cn/"),
    .init("cloud", "清华云盘", "学校云端文件与共享", "网络", "cloud", "https://cloud.tsinghua.edu.cn/"),
    .init("net", "校园网自助服务", "网络账号与使用情况", "网络", "globe", "https://usereg.tsinghua.edu.cn/"),
    .init("vpn", "WebVPN", "校外访问校内资源", "网络", "globe", "https://webvpn.tsinghua.edu.cn/"),
    .init("it", "信息化服务", "技术支持与软件资源", "网络", "settings", "https://www.itc.tsinghua.edu.cn/"),
  ]
  func route(role: String) -> String {
    if key == "transcript", role == "yjs" { return "E35232808C08C8C5F199F13BF6B7F5D0" }
    return routing
  }
  var canQuery: Bool {
    ["transcript", "evaluation", "classrooms", "academic", "fitness", "invoice"].contains(key)
  }
  // Fixed service destinations from THU Info's constants/strings.ts, used
  // only when the user explicitly switches the current query to WebVPN.
  func vpnEntry(_ role: String) -> URL? {
    let office = "https://webvpn.tsinghua.edu.cn/http/77726476706e69737468656265737421eaff4b8b69336153301c9aa596522b20bc86e6e559a9b290/"
    switch key {
    case "classrooms": return URL(string: office + "portal3rd.do?url=/portal3rd.do&m=jasJy_Xs_Js_index")
    case "transcript": return URL(string: office + (role == "yjs"
      ? "cj.cjCjbAll.do?m=yjs_cjdcx&cjdlx=zw" : "cj.cjCjbAll.do?m=bks_cjdcx&cjdlx=zw&flag=di1"))
    case "evaluation": return URL(string: "https://webvpn.tsinghua.edu.cn/http/77726476706e69737468656265737421faef469069336153301c9aa596522b20e33c1eb39606919f/jxpg/f/jxpg/wj/xs/pgkcList")
    case "fitness": return URL(string: office + "tyjx.tyjx_tc_xscjb.do?m=jsonCj")
    case "invoice": return URL(string: "https://webvpn.tsinghua.edu.cn/https/77726476706e69737468656265737421f4ed519669247b59700f81b9991b2631aee63c51/invoiceSys/")
    default: return nil
    }
  }
  var destinationLabel: String {
    switch key {
    case "learn": return "我的课程"
    case "year": return "校历与假期"
    case "registration": return "选课安排"
    case "info": return "校园事务"
    case "seat", "record", "room": return "应用内预约"
    default: return canQuery ? "应用内查询" : "应用内 · 校方系统"
    }
  }
  static func service(_ key: String) -> CampusService? {
    if key == "registrationVPN" {
      // The same university WebVPN entry used by THU Info for registration.
      return .init(key, "校外选课", "通过学校 WebVPN 进入选课系统", "教学", "courses",
        "https://webvpn.tsinghua.edu.cn/http/77726476706e69737468656265737421eaff4b8b3f3b2653770bc7b88b5c2d320506b1aec738590a49ba/xklogin.do")
    }
    if key.hasPrefix("branch-") {
      let area = String(key.dropFirst(7))
      guard branches.contains(area) else { return nil }
      return .init(
        key, "选座预约", "登录后按图书馆规则选择时间和座位。", "图书馆", "chair",
        "https://seat.lib.tsinghua.edu.cn/home/web/seat/area/" + area)
    }
    return all.first { $0.key == key }
  }
  static var json: String {
    let records = all.map {
      [
        "key": $0.key, "title": $0.title, "description": $0.subtitle,
        "category": $0.category, "icon": $0.icon,
        "via": $0.destinationLabel,
        "view": $0.canQuery ? "query" : "service",
      ]
    }
    let data = try! JSONSerialization.data(withJSONObject: records)
    return String(decoding: data, as: UTF8.self)
  }
}

@MainActor extension Application {
  func present(_ panel: Portal, refresh: String? = nil, afterLogin: ((String?) -> Void)? = nil) {
    if !panel.silentFile { dropLearnReader() }
    if afterLogin == nil { sync.cancel() }
    portal = panel
    panel.host = self
    if panel.silentFile {
      send("transfer", "正在向学校请求文件…")
      panel.deadline = Timer.scheduledTimer(withTimeInterval: 55, repeats: false) {
        [weak panel] _ in
        Task { @MainActor in
          if panel?.transfer.task == nil { panel?.finishFile("未收到文件，请确认登录状态与下载权限。") }
        }
      }
    } else if let content = panel.window.contentView {
      // Login and explicitly chosen school pages share the main window.
      // The local dashboard remains in memory, including any unsent draft.
      let layer = NSView(frame: web.bounds)
      layer.wantsLayer = true
      layer.layer?.backgroundColor = NSColor.windowBackgroundColor.cgColor
      panel.window.contentView = nil
      content.frame = NSRect(
        x: 0, y: 0, width: layer.bounds.width, height: layer.bounds.height - 30)
      content.autoresizingMask = [.width, .height]
      layer.addSubview(content)
      window.contentView = layer
      window.makeFirstResponder(panel.web)
    }
    panel.didReturn = { [weak self, weak panel] data in
      guard let self, let panel, self.portal === panel else { return }
      if !panel.silentFile {
        self.web.frame = self.window.contentView?.bounds ?? self.web.frame
        self.window.contentView = self.web
        self.window.makeFirstResponder(self.web)
      }
      self.portal = nil
      if let afterLogin {
        afterLogin(data)
      } else if panel.kind == "loginOnly" {
        self.send("authReturn")
      } else if let target = panel.attachment, target.fileName == nil {
        self.returnAttachments(target, data: data, login: data == nil)
      } else if let data {
        if SchoolLogin.sources.contains(panel.kind) && panel.attachment == nil {
          self.sync.readManually(panel.kind)
        }
        self.send("result", data)
      } else if let refresh {
        self.send("recheck", refresh)
      }
    }
  }
  func seatAvailability(_ branch: String, tomorrow: Bool, floor: String, force: Bool) {
    // An overview already in flight can finish while a branch is open.
    if branch.isEmpty {
      overviewQuery?.cancel()
      overviewQuery = Task { [weak self] in
        guard let self else { return }
        let data = try? await library.overview()
        guard !Task.isCancelled else { return }
        if let data { sendData("availability", data) } else { send("overviewError") }
      }
      return
    }
    publicQuery?.cancel()
    planQuery?.cancel()
    onlineSeats.removeAll()
    publicAreas.removeAll()
    publicQuery = Task { [weak self] in
      guard let self else { return }
      let result = try? await library.areas(branch, tomorrow: tomorrow, floor: floor, force: force)
      guard !Task.isCancelled else { return }
      guard let result, let values = result["sections"] as? [[String: Any]],
        let date = result["date"] as? String
      else {
        send("availability", "")
        return
      }
      publicAreas = Set(values.compactMap { $0["id"] as? String })
      publicFloor = floor
      publicSections = values
      publicDate = date
      publicBranch = branch
      publicTime = Date()
      sendData("availability", result)
    }
  }
  func seatNumbers(_ section: String, date: String, branch: String, tomorrow: Bool, ticket: String)
  {
    publicQuery?.cancel()
    planQuery?.cancel()
    onlineSeats.removeAll()
    let context: [String: Any] = ["section": section, "date": date, "ticket": ticket]
    guard UUID(uuidString: ticket) != nil, publicAreas.contains(section), publicDate == date,
      publicBranch == branch,
      Date().timeIntervalSince(publicTime) < 600
    else {
      sendData("seatMap", context)
      sendData("spaces", context)
      return
    }
    planQuery = Task { [weak self] in
      guard let self else { return }
      var map = context
      if let src = try? await library.seatPlan(section) { map["src"] = src }
      guard !Task.isCancelled else { return }
      sendData("seatMap", map)
    }
    publicQuery = Task { [weak self] in
      guard let self else { return }
      let result = try? await library.spaces(section, date: date, tomorrow: tomorrow)
      guard !Task.isCancelled else { return }
      guard var payload = result else {
        sendData("spaces", context)
        return
      }
      if payload["date"] as? String == date, payload["section"] as? String == section,
        let area = self.publicSections.first(where: { $0["id"] as? String == section }),
        let name = area["name"] as? String, let floorName = area["floor"] as? String,
        let choices = payload["choices"] as? [[String: String]],
        let segment = payload["segment"] as? String,
        let start = payload["from"] as? String, let end = payload["end"] as? String
      {
        let groups = Dictionary(grouping: choices) { $0["name"] ?? "" }
        for (number, entries) in groups where entries.count == 1 && !number.isEmpty {
          guard let id = entries.first?["id"] else { continue }
          self.onlineSeats[number] = [
            "name": number, "seatId": id, "section": section, "sectionName": name,
            "floor": self.publicFloor, "floorName": floorName, "branch": branch, "segment": segment,
            "date": date, "from": start, "end": end,
          ]
        }
      }
      payload["ticket"] = ticket
      self.sendData("spaces", payload)
    }
  }
  func openService(_ key: String, role: String, selection: String = "") {
    guard let target = CampusService.service(key), Portal.isSchool(target.link), portal == nil
    else { return }
    let sheet = Portal(
      "service", role: role, vpn: false, ranges: [], detail: target.link, store: store,
      service: target)
    if key.hasPrefix("branch-") && !selection.isEmpty {
      sheet.seatSelection = String(
        selection.components(separatedBy: .controlCharacters).joined(separator: " ").prefix(96))
    }
    let check = key.hasPrefix("branch-") || ["seat", "record"].contains(key) ? "seats" : nil
    present(sheet, refresh: check)
  }
}
