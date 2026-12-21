import Cocoa
import WebKit

@MainActor final class FileTransfer: NSObject, WKDownloadDelegate {
  weak var owner: Portal?
  var task: WKDownload?
  private var target: URL?
  private var staging: URL?
  private var timer: Timer?
  private var existing: Date?
  private var expected: Int64 = -1
  #if DEBUG
    var testDestination: URL?
    var testCompletion: ((Bool) -> Void)?
  #endif
  static func safeName(_ input: String) -> String {
    let bad = CharacterSet.controlCharacters.union(
      CharacterSet(
        charactersIn: "/:\\\u{202A}\u{202B}\u{202C}\u{202D}\u{202E}\u{2066}\u{2067}\u{2068}\u{2069}"
      ))
    let name = input.components(separatedBy: bad).joined(separator: "_")
      .trimmingCharacters(in: .whitespacesAndNewlines.union(CharacterSet(charactersIn: ".")))
    return name.isEmpty ? "学堂文件" : String(name.prefix(180))
  }
  static func validResponse(_ response: URLResponse) -> Bool {
    guard let url = response.url, Portal.isDownloadURL(url) else { return false }
    if let http = response as? HTTPURLResponse {
      guard (200...299).contains(http.statusCode) else { return false }
      let kind = http.mimeType?.lowercased() ?? ""
      let attachment =
        http.value(forHTTPHeaderField: "Content-Disposition")?.lowercased().contains("attachment")
        == true
      if !attachment
        && (kind.contains("html") || kind.contains("json") || kind.contains("xml")
          || kind == "text/plain")
      {
        return false
      }
      if ["/f/login", "/login"].contains(url.path) || url.host == "id.tsinghua.edu.cn" {
        return false
      }
    }
    return true
  }
  func attach(_ download: WKDownload) {
    guard let owner, !owner.closed, !owner.automatic, task == nil else {
      download.cancel(nil)
      return
    }
    task = download
    download.delegate = self
    owner.read.isEnabled = false
    owner.spinner.startAnimation(nil)
    owner.cancelDownload.isHidden = false
    owner.status("正在准备文件…")
  }
  @objc func updateProgress() {
    guard let task else { return }
    let total = task.progress.totalUnitCount
    let done = task.progress.completedUnitCount
    let label = ByteCountFormatter.string(fromByteCount: max(0, done), countStyle: .file)
    let amount =
      total > 0
      ? label + " / " + ByteCountFormatter.string(fromByteCount: total, countStyle: .file) : label
    owner?.status("正在下载　" + amount + "　" + (target?.lastPathComponent ?? ""))
  }
  func download(
    _ download: WKDownload, decideDestinationUsing response: URLResponse,
    suggestedFilename: String, completionHandler: @escaping (URL?) -> Void
  ) {
    guard download === task, let owner, !owner.closed, !owner.automatic,
      Self.validResponse(response),
      owner.parentWindow.attachedSheet == nil
    else {
      completionHandler(nil)
      if download === task {
        let login = (response as? HTTPURLResponse)?.statusCode == 401
          || response.url?.host == "id.tsinghua.edu.cn" || response.url?.path == "/f/login"
        end("学校未返回可保存的文件，请确认登录状态与下载权限。", error: true, login: login)
      }
      return
    }
    expected = response.expectedContentLength
    let save = NSSavePanel()
    var name = Self.safeName(suggestedFilename)
    if ["downloadFile", "download", "unknown"].contains(name), let item = owner.item {
      name = Self.safeName(item.title)
    }
    if let fileName = owner.attachment?.fileName,
      ["downloadFile", "download", "unknown", owner.attachment?.fields["key"] ?? ""].contains(name)
    {
      name = Self.safeName(fileName)
    }
    save.nameFieldStringValue = name
    save.canCreateDirectories = true
    save.message = "来自 " + (response.url?.host ?? "学校页面") + "。保存后不会自动打开文件。"
    let choose: (URL?) -> Void = { [weak self] destination in
      guard let self, download === self.task, let url = destination, self.owner?.closed == false
      else {
        completionHandler(nil)
        if download === self?.task { self?.end("已取消下载。") }
        return
      }
      self.target = url
      // Avoid leaving a partial file in the chosen location or touching an
      // existing destination until WebKit finishes successfully.
      if FileManager.default.fileExists(atPath: url.path) {
        guard
          let props = try? url.resourceValues(forKeys: [
            .isRegularFileKey, .contentModificationDateKey, .isSymbolicLinkKey,
          ]),
          props.isRegularFile == true, props.isSymbolicLink == false,
          let date = props.contentModificationDate
        else {
          completionHandler(nil)
          self.end("请另选一个文件名。", error: true)
          return
        }
        self.existing = date
      }
      do {
        let directory = url.deletingLastPathComponent().appendingPathComponent(
          ".qingxu-" + UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(
          at: directory, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
        let path = directory.appendingPathComponent(url.lastPathComponent)
        self.staging = path
        self.updateProgress()
        self.timer = Timer.scheduledTimer(
          timeInterval: 0.4, target: self, selector: #selector(self.updateProgress), userInfo: nil,
          repeats: true)
        completionHandler(path)
      } catch {
        completionHandler(nil)
        self.end("目标位置不可写，请换一个文件夹重试。", error: true)
      }
    }
    #if DEBUG
      if let url = testDestination {
        choose(url)
        return
      }
    #endif
    save.beginSheetModal(for: owner.parentWindow) { r in choose(r == .OK ? save.url : nil) }
  }
  func download(
    _ download: WKDownload, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest,
    decisionHandler: @escaping (WKDownload.RedirectPolicy) -> Void
  ) {
    let allowed =
      download === task && request.url.map(Portal.isSchool) == true
      && request.url?.host != "id.tsinghua.edu.cn"
    decisionHandler(allowed ? .allow : .cancel)
    if !allowed && download === task {
      end("文件链接跳转到了登录页或校外地址，已停止下载。", error: true, login: request.url?.host == "id.tsinghua.edu.cn")
    }
  }
  func downloadDidFinish(_ download: WKDownload) {
    guard download === task, let target, let staging else { return }
    do {
      let fm = FileManager.default
      let data = try staging.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
      guard data.isRegularFile == true, let size = data.fileSize, size > 0 || expected == 0 else {
        end("下载内容为空，未覆盖已有文件。", error: true)
        return
      }
      if let existing {
        let current = try target.resourceValues(forKeys: [
          .contentModificationDateKey, .isSymbolicLinkKey, .isRegularFileKey,
        ])
        guard current.contentModificationDate == existing, current.isRegularFile == true,
          current.isSymbolicLink == false
        else {
          end("目标文件在下载过程中被修改，未覆盖它。请另存为新文件。", error: true)
          return
        }
        _ = try fm.replaceItemAt(
          target, withItemAt: staging, backupItemName: nil, options: [.usingNewMetadataOnly])
      } else {
        try fm.moveItem(at: staging, to: target)
      }
      end("已保存「" + target.lastPathComponent + "」。", completed: true)
    } catch { end("未能保存文件，请检查剩余空间与目标位置。", error: true) }
  }
  func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
    if download === task { end("文件未下载完成，请检查网络或登录状态后重试。", error: true) }
  }
  func cancel() {
    guard let task else { return }
    task.cancel(nil)
    end("已取消下载。")
  }
  private func end(_ message: String, error: Bool = false, completed: Bool = false, login: Bool = false) {
    task?.delegate = nil
    task = nil
    timer?.invalidate()
    timer = nil
    if let staging {
      let fm = FileManager.default
      let parent = staging.deletingLastPathComponent()
      // Only remove the app-created temporary directory for this transfer.
      if parent.lastPathComponent.hasPrefix(".qingxu-") { try? fm.removeItem(at: parent) }
    }
    staging = nil
    target = nil
    existing = nil
    expected = -1
    owner?.cancelDownload.isHidden = true
    owner?.spinner.stopAnimation(nil)
    if let owner {
      if owner.kind == "downloadFile" {
        owner.read.isEnabled = true
      } else if owner.kind == "homework" {
        owner.read.isEnabled =
          owner.item?.matchesForm(owner.web.url) == true && !owner.submissionLocked
      } else {
        owner.read.isEnabled = owner.canRead(owner.web.url)
      }
      if owner.silentFile { owner.finishFile(message, login: login) }
      else { owner.status(message, error: error) }
    }
    #if DEBUG
      testCompletion?(completed)
    #endif
  }
}

@MainActor extension Portal {
  static func isDownloadURL(_ url: URL) -> Bool {
    if isSchool(url) { return true }
    guard url.scheme == "blob", let origin = URL(string: String(url.absoluteString.dropFirst(5)))
    else { return false }
    return isSchool(origin)
  }
  @objc func stopTransfer() { transfer.cancel() }
  func webView(
    _ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void
  ) {
    guard !automatic, !closed, !silentFile, parentWindow.attachedSheet == nil,
      let url = frame.request.url, Self.isSchool(url), webView.url.map(Self.isSchool) == true
    else {
      completionHandler(nil)
      return
    }
    let picker = NSOpenPanel()
    picker.message = "仅向 " + (url.host ?? "学校页面") + " 提供你选择的文件。"
    picker.allowsMultipleSelection = parameters.allowsMultipleSelection
    picker.canChooseDirectories = false
    picker.canChooseFiles = true
    let initial = webView.url
    picker.beginSheetModal(for: parentWindow) { [weak self] response in
      guard response == .OK, self?.web.url == initial, self?.closed == false else {
        completionHandler(nil)
        return
      }
      completionHandler(picker.urls)
    }
  }
  func webView(
    _ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
    decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
  ) {
    guard let url = response.response.url else {
      decisionHandler(.cancel)
      return
    }
    let header =
      (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition")?
      .lowercased() ?? ""
    let file =
      header.contains("attachment") || !response.canShowMIMEType
      || (url.host == "learn.tsinghua.edu.cn" && url.path.hasSuffix("/downloadFile"))
    if file {
      let allow =
        !automatic && !closed && transfer.task == nil
        && FileTransfer.validResponse(response.response)
      decisionHandler(allow ? .download : .cancel)
      if !allow && !automatic {
        spinner.stopAnimation(nil)
        status("无法下载，请核对登录状态或等待当前文件完成。", error: true)
      }
      return
    }
    if response.isForMainFrame && !Self.isSchool(url) {
      decisionHandler(.cancel)
      return
    }
    decisionHandler(.allow)
  }
  func webView(
    _ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload
  ) { transfer.attach(download) }
  func webView(
    _ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload
  ) { transfer.attach(download) }
}
