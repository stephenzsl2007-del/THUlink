import Cocoa
import ImageIO
import WebKit

// The dashboard may identify a record and select a file. It cannot provide
// a download URL or credentials. Both requests begin at a fixed school entry.
struct AttachmentTarget {
  static let learnHome = URL(string: "https://learn.tsinghua.edu.cn/f/wlxt/index/course/student/")!
  let source: String
  let fields: [String: String]
  let request: String
  let fileName: String?
  var entry: URL {
    source == "learn" ? Self.learnHome : URL(string: "https://info.tsinghua.edu.cn/f/info/gxfw_fg/common/index")!
  }

  init?(_ body: [String: Any], download: Bool) {
    func valid(_ s: String) -> Bool {
      !s.isEmpty && s.utf8.count <= 128 && s != "." && s != ".."
        && s.utf8.allSatisfy {
          (48...57).contains($0) || (65...90).contains($0) || (97...122).contains($0)
            || [45, 46, 95].contains($0)
        }
    }
    guard let value = body["value"] as? String, valid(value),
      let kind = body["kind"] as? String, ["hw", "gg", "info"].contains(kind),
      let request = body["request"] as? String, valid(request)
    else { return nil }
    self.request = request
    source = kind == "info" ? "info" : "learn"
    var args = ["kind": kind, "id": value]
    if source == "learn" {
      guard let course = body["courseId"] as? String, valid(course) else { return nil }
      args["courseId"] = course
      if body["images"] as? Bool == true { args["images"] = "yes" }
      if kind == "hw", body["state"] as? String == "todo" { args["state"] = "todo" }
      if kind == "gg", let hint = body["hint"] as? String {
        args["hint"] = String(hint.prefix(512))
      }
    }
    if download {
      guard let key = body["key"] as? String, valid(key) || (source == "learn" && key.isEmpty),
        let name = body["name"] as? String, !name.isEmpty, name.count <= 512,
        let group = body["group"] as? String, !group.isEmpty, group.count <= 20
      else { return nil }
      args["key"] = key
      args["name"] = name
      args["group"] = group
      fileName = name
    } else {
      fileName = nil
    }
    fields = args
  }
}

// Inline illustrations live only in memory. Keep original pixels for
// zooming, but don't forward arbitrary URLs or markup from a school page.
enum InlinePicture {
  private static let types = [
    "png": "public.png", "jpeg": "public.jpeg", "gif": "com.compuserve.gif",
    "webp": "org.webmproject.webp",
  ]
  static func checked(_ parts: [[String: String]]) -> [[String: String]] {
    var bytesLeft = 12 * 1024 * 1024
    var pixelsLeft = 48_000_000
    var output = [[String: String]]()
    for part in parts.prefix(51) {
      if let text = part["text"] {
        output.append(["text": String(text.prefix(32_000))])
        continue
      }
      var item = ["alt": String((part["alt"] ?? "").prefix(150))]
      defer { output.append(item) }
      guard let uri = part["data"], let comma = uri.firstIndex(of: ","),
        let type = types.first(where: { uri[..<comma] == "data:image/\($0.key);base64" }),
        uri.utf8.count <= (bytesLeft + 2) / 3 * 4 + 32,
        let data = Data(base64Encoded: String(uri[uri.index(after: comma)...])),
        data.count <= min(bytesLeft, 8 * 1024 * 1024),
        let image = CGImageSourceCreateWithData(data as CFData, nil),
        CGImageSourceGetType(image) as String? == type.value,
        let properties = CGImageSourceCopyPropertiesAtIndex(image, 0, nil) as? [CFString: Any],
        let w = properties[kCGImagePropertyPixelWidth] as? Int,
        let h = properties[kCGImagePropertyPixelHeight] as? Int,
        (1...16384).contains(w), (1...16384).contains(h), w * h <= min(pixelsLeft, 32_000_000)
      else {
        item["issue"] = part["issue"] ?? "invalid"
        continue
      }
      bytesLeft -= data.count
      pixelsLeft -= w * h
      item["data"] = uri
    }
    return output
  }
}

@MainActor extension Application {
  func dropLearnReader() {
    learnReaderExpiry?.invalidate()
    learnReaderExpiry = nil
    let reader = readyLearnReader
    readyLearnReader = nil
    reader?.backgroundResult = nil
    reader?.finishRefresh(nil)
  }
  private func saveLearnReader(_ reader: Portal) {
    guard !sync.clearing, sync.remember, reader.readyForDetail else { return }
    dropLearnReader()
    readyLearnReader = reader
    // Release the idle WebView after a short browsing session. No keepalive.
    learnReaderExpiry = Timer.scheduledTimer(withTimeInterval: 180, repeats: false) {
      [weak self, weak reader] _ in
      Task { @MainActor in
        guard let self, let reader, self.readyLearnReader === reader else { return }
        self.dropLearnReader()
      }
    }
  }
  func prepareLearnReader() {
    guard sync.remember, !sync.clearing, readyLearnReader == nil, attachmentLookup == nil,
      portal == nil, operation == nil else { return }
    // Only open the normal student landing page. No announcement is read or
    // marked as read, and this window cannot start automatic sign-in.
    let reader = Portal("learn", role: "", vpn: false, ranges: [],
      detail: AttachmentTarget.learnHome, store: store, automatic: true)
    reader.preparingDetail = true
    readyLearnReader = reader
    reader.startRefresh { [weak self, weak reader] _, _ in
      guard let self, let reader, self.readyLearnReader === reader else { return }
      self.readyLearnReader = nil
      if reader.readyForDetail { self.saveLearnReader(reader) }
    }
  }
  private func lookupCompletion(_ panel: Portal, _ target: AttachmentTarget) -> (String?, Bool) -> Void {
    { [weak self, weak panel] data, login in
      guard let self, let panel, self.attachmentLookup === panel else { return }
      self.attachmentLookup = nil
      if data != nil && !login { self.saveLearnReader(panel) }
      self.returnAttachments(target, data: data, login: login, issue: panel.detailIssue)
    }
  }
  func cancelAttachments() {
    let job = attachmentLookup
    attachmentLookup = nil
    job?.backgroundResult = nil
    job?.finishRefresh(nil)
  }
  func requestAttachments(_ body: [String: Any], action: String) {
    let download = action == "downloadAttachment"
    let interactive = action == "attachmentLogin"
    guard let target = AttachmentTarget(body, download: download) else {
      if !download, let request = body["request"] as? String {
        sendData("attachments", ["request": request, "issue": "format"])
      }
      send("error", "无法确定附件来源，请重新同步后再试。")
      return
    }
    guard portal == nil, operation == nil else {
      if download { send("message", "请等当前操作结束后再下载。") }
      else { returnAttachments(target, data: nil, login: false, issue: "busy") }
      return
    }
    cancelAttachments()
    if target.source == "learn", !download, !interactive, let reader = readyLearnReader {
      learnReaderExpiry?.invalidate()
      learnReaderExpiry = nil
      readyLearnReader = nil
      attachmentLookup = reader
      if reader.resumeDetail(target, completion: lookupCompletion(reader, target)) { return }
      attachmentLookup = nil
    }
    let panel = Portal(
      target.source, role: "", vpn: false, ranges: [], detail: interactive ? nil : target.entry,
      store: store, automatic: !(download || interactive), attachment: target)
    if download || interactive {
      if interactive { panel.resumeVerification = true }
      present(panel)
      return
    }
    attachmentLookup = panel
    panel.startRefresh(lookupCompletion(panel, target))
  }
  func returnAttachments(_ target: AttachmentTarget, data: String?, login: Bool, issue: String = "") {
    var result: [String: Any] = ["request": target.request, "login": login]
    if !issue.isEmpty { result["issue"] = issue }
    if let data,
      let record = (try? JSONSerialization.jsonObject(with: Data(data.utf8))) as? [String: Any],
      let files = record["attachments"] as? [[String: String]]
    {
      result["files"] = files
      if record["missingFiles"] as? Bool == true { result["missingFiles"] = true }
      sync.readManually(target.source)
      if let text = record["text"] as? String, !text.isEmpty { result["text"] = text }
      if target.source == "learn", let parts = record["parts"] as? [[String: String]] {
        result["parts"] = InlinePicture.checked(parts)
        if let revision = record["imageRevision"] as? String, revision.utf8.count == 64 {
          result["imageRevision"] = revision
        }
      }
    }
    if let json = try? JSONSerialization.data(withJSONObject: result) {
      send("attachments", String(decoding: json, as: UTF8.self))
    }
  }
}

@MainActor extension Portal {
  func downloadAttachment() {
    guard let attachment, let name = attachment.fileName, canRead(web.url), transfer.task == nil
    else { return }
    actionStarted = true
    busy = true
    read.isEnabled = false
    spinner.startAnimation(nil)
    status("正在核对并下载「" + String(name.prefix(65)) + "」…")
    action("attachment", arguments: attachment.fields) { [weak self] result in
      guard let self else { return }
      self.busy = false
      guard self.transfer.task == nil else { return }
      self.spinner.stopAnimation(nil)
      self.read.isEnabled = self.canRead(self.web.url)
      switch result {
      case "opening":
        self.status("请在保存窗口核对文件名和位置。若未弹出，可点「下载附件」重试。")
      case "changed":
        self.status("附件已更改或移除。请关闭此页，刷新附件列表后重新选择。", error: true)
      case "login", "wrongPage":
        if self.silentFile { self.finishFile("登录已过期，已暂停下载。", login: true) }
        else { self.status("请重新登录学校页面，再点「下载附件」。", error: true) }
      default:
        self.status("附件暂时不可下载。请检查网络和访问权限，或回到详情打开学校原页。", error: true)
      }
    }
  }
}
