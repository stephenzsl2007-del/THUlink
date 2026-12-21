import Cocoa
import WebKit

struct SchoolItem {
  let courseId: String
  let course: String
  let title: String
  let id: String
  let destination: URL
  let mode: String
  let quick: Bool
  init?(_ mode: String, body: [String: Any]) {
    func identifier(_ value: String) -> Bool {
      value.range(of: "^[a-zA-Z0-9_.-]{1,128}$", options: .regularExpression) != nil && value != "."
        && value != ".."
    }
    guard let id = body["value"] as? String, identifier(id),
      let courseId = body["courseId"] as? String, identifier(courseId),
      let title = body["title"] as? String, !title.isEmpty, title.count <= 1024,
      let course = body["course"] as? String, !course.isEmpty, course.count <= 512
    else { return nil }
    self.id = id
    self.courseId = courseId
    self.course = course
    self.title = title
    self.mode = mode
    quick = mode == "homework" && body["quick"] as? Bool == true
    let base = "https://learn.tsinghua.edu.cn/f/wlxt/"
    var parts = URLComponents(string: base)!
    switch mode {
    case "homework", "homeworkDetail":
      parts.path += "kczy/zy/student/" + (mode == "homework" ? "tijiao" : "viewCj")
      parts.queryItems = [.init(name: "wlkcid", value: courseId), .init(name: "xszyid", value: id)]
    case "downloadFile":
      parts.path += "index/course/student/course"
      parts.queryItems = [.init(name: "wlkcid", value: courseId)]
    case "previewFile":
      parts.path += "kc/wj_wjb/student/beforePlay"
      parts.queryItems = [
        .init(name: "wjid", value: id), .init(name: "mk", value: "mk_kcwj"),
        .init(name: "browser", value: "-1"), .init(name: "sfgk", value: "0"),
        .init(name: "pageType", value: "all"),
      ]
    default: return nil
    }
    guard let result = parts.url else { return nil }
    self.destination = result
  }
  func matchesForm(_ url: URL?) -> Bool {
    guard mode == "homework", let url,
      let u = URLComponents(url: url, resolvingAgainstBaseURL: false),
      u.scheme == "https", u.host == "learn.tsinghua.edu.cn", u.port == nil || u.port == 443,
      u.user == nil, u.password == nil,
      u.path == destination.path
    else { return false }
    return u.queryItems?.filter { $0.name == "wlkcid" }.map(\.value) == [courseId]
      && u.queryItems?.filter { $0.name == "xszyid" }.map(\.value) == [id]
  }
}

@MainActor extension Portal {
  static var actionSource: String? {
    guard let url = Bundle.main.url(forResource: "actions", withExtension: "js") else { return nil }
    return try? String(contentsOf: url, encoding: .utf8)
  }
  func action(_ name: String, arguments: [String: Any], onComplete: @escaping (String) -> Void) {
    guard !automatic, !closed, let page = web.url, Self.isSchool(page),
      let script = Self.actionSource
    else {
      onComplete("wrongPage")
      return
    }
    web.callAsyncJavaScript(
      script + "\nreturn await schoolAction(operation,item)",
      arguments: ["operation": name, "item": arguments], in: nil, in: .defaultClient
    ) { [weak self] response in
      guard let self, !self.closed else { return }
      guard case .success(let data) = response, let value = data as? String else {
        onComplete(name == "submit" ? "unknown" : "unavailable")
        return
      }
      onComplete(value)
    }
  }

  @objc func actionPressed() {
    guard !automatic, !closed, !busy, parentWindow.attachedSheet == nil else { return }
    if attachment != nil {
      downloadAttachment()
      return
    }
    switch kind {
    case "service":
      guard let service, !service.routing.isEmpty || service.key == "registration",
        web.url?.host == "info.tsinghua.edu.cn",
        web.url?.path.hasPrefix("/f/info/") == true
      else { return }
      actionStarted = true
      read.isEnabled = false
      status("正在从信息门户打开「" + service.title + "」…")
      let route = service.key == "registration" ? "registration" : service.route(role: role)
      action("service", arguments: ["service": route]) { [weak self] value in
        guard let self, value != "opening", !self.web.isLoading,
          self.web.url?.host == "info.tsinghua.edu.cn"
        else { return }
        self.read.isEnabled = true
        self.status("未能直达「" + service.title + "」，请在信息门户的应用列表中选择。部分服务需要校园网或 WebVPN。", error: true)
      }
    case "downloadFile":
      guard let item, web.url?.host == "learn.tsinghua.edu.cn",
        web.url?.path.hasPrefix("/f/wlxt/") == true, transfer.task == nil
      else { return }
      actionStarted = true
      read.isEnabled = false
      status("正在向网络学堂请求「" + String(item.title.prefix(60)) + "」…")
      action("file", arguments: ["fileId": item.id]) { [weak self] result in
        guard let self, self.transfer.task == nil else { return }
        self.read.isEnabled = true
        if result != "opening" {
          self.status("学堂没有返回可下载的文件。请确认已登录、有下载权限，或在下方课程文件区下载。", error: true)
        }
      }
    case "homework":
      guard let item, item.quick, item.matchesForm(web.url), !submissionLocked else { return }
      let form = SubmissionForm(target: item, portal: self)
      composer = form
      form.present()
    default: break
    }
  }

  func pageActions() {
    if let attachment {
      read.isEnabled = canRead(web.url) && transfer.task == nil
      if attachment.fileName == nil {
        status(read.isEnabled ? "点「读取附件」更新当前条目的附件并返回详情。" : "请在学校页面登录，再点「读取附件」返回当前详情。")
        return
      }
      if read.isEnabled && !actionStarted {
        actionPressed()
      } else if transfer.task == nil {
        status(read.isEnabled ? "请点击「下载附件」重试。" : "请在下方学校页面登录，返回后再下载附件。")
      }
      return
    }
    if kind == "seats" {
      status(
        read.isEnabled
          ? "读取当前记录页的预约位置、日期和状态。返回 THUlink 后也可查看和取消符合条件的预约。" : "请登录座位预约系统，再点「我的预约」。进入预约记录页后可同步到 THUlink。")
      return
    }
    if let service {
      if !seatSelection.isEmpty {
        status("意向座位　" + seatSelection + "。尚未预订，请在图书馆页面重新选择并确认。")
        return
      }
      let ready =
        web.url?.host == "info.tsinghua.edu.cn" && web.url?.path.hasPrefix("/f/info/") == true
      read.isEnabled = ready && (!service.routing.isEmpty || service.key == "registration")
      if read.isEnabled && !actionStarted {
        actionPressed()
        return
      }
      let tip = service.category == "图书馆" ? "此处为馆方原页，页面操作会直接作用于学校系统。" : "页面上的操作会直接作用于学校系统。"
      status(service.title + " · " + (service.key == "registration" ? "请核对选课学期和志愿，确认后再提交。" : tip))
      return
    }
    guard let item else { return }
    let loggedIn =
      web.url?.host == "learn.tsinghua.edu.cn" && web.url?.path.hasPrefix("/f/wlxt/") == true
    if !loggedIn {
      status("请先登录网络学堂，再点「返回入口」打开对应课程。")
      return
    }
    switch item.mode {
    case "downloadFile":
      read.isEnabled = transfer.task == nil
      if !actionStarted { actionPressed() } else { status("可点击「下载文件」重试。请在保存窗口核对文件名。") }
    case "homeworkDetail":
      status("作业要求与附件 · " + String(item.title.prefix(52)) + "。点击学堂中的附件链接选择保存位置。")
    case "previewFile":
      status("网络学堂预览 · " + String(item.title.prefix(85)) + "。预览受文件格式和课程权限限制。")
    case "homework":
      if !item.matchesForm(web.url) && !submissionLocked {
        status("已进入网络学堂。如需打开所选作业，请点击「返回入口」。已提交的作业请先在学堂核实。")
        return
      }
      read.isEnabled = item.quick && item.matchesForm(web.url) && !submissionLocked
      status(
        String(item.course.prefix(32)) + " · " + String(item.title.prefix(50)) + "。"
          + (read.isEnabled ? "请使用下方学校表单或「快捷提交」，两处内容互相独立。" : "请在学校页面核对提交状态及规则。") + "关闭后将尝试更新作业状态。")
    default: break
    }
  }
}
