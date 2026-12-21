import Cocoa
import WebKit

// This sheet exists only while the addressed assignment's official form is visible.
// The application never retains a draft, a file path, or an answer on disk.
@MainActor final class SubmissionForm: NSObject, NSWindowDelegate {
  weak var portal: Portal?
  let target: SchoolItem
  let panel = NSPanel(
    contentRect: NSRect(x: 0, y: 0, width: 580, height: 455),
    styleMask: [.titled, .closable], backing: .buffered, defer: false)
  let answer = NSTextView(frame: NSRect(x: 0, y: 0, width: 516, height: 142))
  let pick = NSButton(title: "选择附件…", target: nil, action: nil)
  let remove = NSButton(title: "移除", target: nil, action: nil)
  let filename = NSTextField(labelWithString: "未选文件")
  let message = NSTextField(wrappingLabelWithString: "")
  let close = NSButton(title: "取消", target: nil, action: nil)
  let review = NSButton(title: "核对提交内容…", target: nil, action: nil)
  let progress = NSProgressIndicator()
  var file: URL?
  var length = 0
  var modified: Date?
  var sending = false
  init(target: SchoolItem, portal: Portal) {
    self.target = target
    self.portal = portal
    super.init()
    panel.title = "网络学堂 · 个人作业"
    panel.delegate = self
    panel.isReleasedWhenClosed = false
    let title = NSTextField(labelWithString: target.title)
    title.font = .boldSystemFont(ofSize: 18)
    title.lineBreakMode = .byTruncatingTail
    title.toolTip = target.title
    let subtitle = NSTextField(labelWithString: target.course + "  ·  learn.tsinghua.edu.cn")
    subtitle.textColor = .secondaryLabelColor
    subtitle.lineBreakMode = .byTruncatingMiddle
    let label = NSTextField(labelWithString: "作业正文")
    label.font = .systemFont(ofSize: 13, weight: .semibold)
    let scroller = NSScrollView()
    scroller.hasVerticalScroller = true
    scroller.borderType = .bezelBorder
    answer.isRichText = false
    answer.isAutomaticQuoteSubstitutionEnabled = false
    answer.isAutomaticDashSubstitutionEnabled = false
    answer.font = .systemFont(ofSize: 14)
    answer.textContainerInset = NSSize(width: 6, height: 8)
    answer.isVerticallyResizable = true
    answer.isHorizontallyResizable = false
    answer.textContainer?.widthTracksTextView = true
    answer.autoresizingMask = [.width]
    scroller.documentView = answer
    pick.target = self
    pick.action = #selector(choose)
    remove.target = self
    remove.action = #selector(clearFile)
    remove.isEnabled = false
    filename.lineBreakMode = .byTruncatingMiddle
    filename.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
    filename.setContentHuggingPriority(.defaultLow, for: .horizontal)
    let row = NSStackView(views: [pick, filename, remove])
    row.spacing = 10
    close.target = self
    close.action = #selector(cancel)
    close.keyEquivalent = "\u{1b}"
    review.target = self
    review.action = #selector(reviewAnswer)
    review.bezelColor = NSColor(calibratedRed: 0.39, green: 0.30, blue: 0.80, alpha: 1)
    progress.style = .spinning
    progress.controlSize = .small
    progress.isDisplayedWhenStopped = false
    let buttons = NSStackView(views: [progress, NSView(), close, review])
    message.maximumNumberOfLines = 3
    info()
    let area = panel.contentView!
    let stack = NSStackView(views: [title, subtitle, label, scroller, row, message, buttons])
    stack.orientation = .vertical
    stack.alignment = .leading
    stack.spacing = 10
    stack.translatesAutoresizingMaskIntoConstraints = false
    area.addSubview(stack)
    NSLayoutConstraint.activate([
      stack.leadingAnchor.constraint(equalTo: area.leadingAnchor, constant: 24),
      stack.trailingAnchor.constraint(equalTo: area.trailingAnchor, constant: -24),
      stack.topAnchor.constraint(equalTo: area.topAnchor, constant: 20),
      stack.bottomAnchor.constraint(equalTo: area.bottomAnchor, constant: -20),
      scroller.heightAnchor.constraint(greaterThanOrEqualToConstant: 120),
      message.heightAnchor.constraint(equalToConstant: 44),
    ])
    for v in [title, subtitle, scroller, row, message, buttons] {
      v.widthAnchor.constraint(equalTo: stack.widthAnchor).isActive = true
    }
  }
  func info(_ text: String = "") {
    message.textColor = text.isEmpty ? .secondaryLabelColor : .systemRed
    message.stringValue =
      text.isEmpty ? "仅提交本窗口填写的正文和所选的一个附件（最多 20 MB）。大文件、富文本和特殊要求请用学堂原表单。取消后不保存草稿。" : text
  }
  func present() {
    guard let portal else { return }
    portal.parentWindow.beginSheet(panel) { [weak portal] _ in portal?.composer = nil }
    panel.makeFirstResponder(answer)
  }
  func windowShouldClose(_ sender: NSWindow) -> Bool {
    cancel()
    return false
  }
  @objc func cancel() {
    guard !sending, panel.attachedSheet == nil else { return }
    portal?.parentWindow.endSheet(panel)
  }
  @objc func clearFile() {
    file = nil
    length = 0
    modified = nil
    filename.stringValue = "未选文件"
    filename.toolTip = nil
    remove.isEnabled = false
    info()
  }
  @objc func choose() {
    let picker = NSOpenPanel()
    picker.canChooseDirectories = false
    picker.allowsMultipleSelection = false
    picker.prompt = "选择附件"
    picker.message = "仅在你核对并确认提交后，THUlink 才会将这个附件发送到网络学堂。"
    picker.beginSheetModal(for: panel) { [weak self] response in
      guard let self, response == .OK, let url = picker.url else { return }
      guard
        let props = try? url.resourceValues(forKeys: [
          .fileSizeKey, .isRegularFileKey, .contentModificationDateKey,
        ]),
        props.isRegularFile == true, let size = props.fileSize,
        (1...20 * 1024 * 1024).contains(size),
        let modified = props.contentModificationDate,
        url.lastPathComponent.rangeOfCharacter(from: .controlCharacters) == nil
      else {
        self.clearFile()
        self.info("请重新选择非空、大小不超过 20 MB 的普通文件。也可通过学堂表单选择较大附件。")
        return
      }
      self.file = url
      self.modified = modified
      self.length = size
      self.remove.isEnabled = true
      self.filename.stringValue =
        url.lastPathComponent + " · "
        + ByteCountFormatter.string(fromByteCount: Int64(size), countStyle: .file)
      self.filename.toolTip = self.filename.stringValue
      self.info()
    }
  }
  @objc func reviewAnswer() {
    guard !sending, let portal, !portal.submissionLocked, target.matchesForm(portal.web.url) else {
      info("页面已经变化，请关闭此窗口并在学堂核对作业。")
      return
    }
    let text = answer.string
    guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || file != nil else {
      info("请填写正文或选择一个附件。")
      return
    }
    guard text.utf16.count <= 40000 else {
      info("正文超过快捷提交上限，请改用学堂表单。")
      return
    }
    let alert = NSAlert()
    alert.messageText = "确定提交到清华大学网络学堂？"
    let preview = text.isEmpty ? "（没有正文）" : String(text.prefix(150)) + (text.count > 150 ? "…" : "")
    alert.informativeText =
      "课程　" + target.course + "\n作业　" + target.title + "\n附件　" + filename.stringValue + "\n正文　"
      + preview + "\n\n确认后会正式提交。下方学堂原表单的内容不会一并提交。"
    alert.addButton(withTitle: "返回编辑")
    alert.addButton(withTitle: "确认提交")
    alert.beginSheetModal(for: panel) { [weak self] result in
      if result == .alertSecondButtonReturn { self?.submit(text) }
    }
  }
  private func submit(_ text: String) {
    guard !sending, let portal, !portal.closed, !portal.submissionLocked,
      !portal.automatic, target.matchesForm(portal.web.url)
    else {
      info("当前页面已变化，本次未提交。")
      return
    }
    var args: [String: Any] = [
      "courseId": target.courseId, "assignment": target.id, "title": target.title, "answer": text,
      "reviewed": true,
    ]
    if let file {
      guard
        let props = try? file.resourceValues(forKeys: [
          .contentModificationDateKey, .fileSizeKey, .isRegularFileKey,
        ]),
        props.isRegularFile == true, props.contentModificationDate == modified,
        props.fileSize == length,
        let data = try? Data(contentsOf: file), data.count == length
      else {
        info("文件已更改或暂时不可读。请重新选择并核对。")
        return
      }
      args["file"] = data.base64EncodedString()
      args["size"] = length
      args["name"] = file.lastPathComponent
    }
    sending = true
    pick.isEnabled = false
    review.isEnabled = false
    remove.isEnabled = false
    close.isEnabled = false
    answer.isEditable = false
    progress.startAnimation(nil)
    message.stringValue = "正在核对学堂最新的未交列表并提交，请保持窗口打开。"
    message.textColor = .secondaryLabelColor
    portal.action("submit", arguments: args) { [weak self] result in
      guard let self, let portal = self.portal else { return }
      self.progress.stopAnimation(nil)
      self.sending = false
      self.close.isEnabled = true
      self.answer.isEditable = true
      self.pick.isEnabled = true
      self.remove.isEnabled = self.file != nil
      switch result {
      case "sent", "unknown", "rejected":
        portal.submissionLocked = true
        portal.read.isEnabled = false
        let sent = result == "sent"
        let status =
          sent
          ? "学堂已确认接收提交。请核对更新后的作业状态。"
          : (result == "rejected" ? "学堂未接受本次提交，请在原表单检查原因。" : "未收到明确结果。请先到学堂核实是否已交，THUlink 不会自动重试。")
        portal.status(status, error: !sent)
        self.message.stringValue = status
        self.message.textColor = sent ? .systemGreen : .systemRed
        self.answer.isEditable = false
        self.pick.isEnabled = false
        self.remove.isEnabled = false
        self.close.title = sent ? "关闭并更新" : "返回学堂核对"
        self.close.action = sent ? #selector(self.finish) : #selector(self.cancel)
        self.review.isHidden = true
      case "changed", "official", "wrongPage":
        self.info("未提交。作业状态或要求与快捷提交不符，请回到学堂原表单核对。")
      default:
        self.info("未能完成提交前的核对，本次未发送。请检查网络、附件和登录状态。")
        self.review.isEnabled = true
      }
    }
  }
  @objc private func finish() {
    let sheet = portal
    cancel()
    sheet?.closePage()
  }
}
