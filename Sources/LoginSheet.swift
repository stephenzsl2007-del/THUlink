import Cocoa

// Size the fields against the sheet itself. NSAlert may fit an accessory
// stack to its empty text cells, even if it was given a large initial frame.
@MainActor final class LoginSheet: NSObject, NSTextFieldDelegate {
  let panel = NSPanel(
    contentRect: NSRect(x: 0, y: 0, width: 468, height: 346),
    styleMask: [.titled, .fullSizeContentView], backing: .buffered, defer: false)
  let user = NSTextField()
  let password = NSSecureTextField()
  let save = NSButton(title: "保存并开启", target: nil, action: nil)
  let dismiss = NSButton(title: "取消", target: nil, action: nil)

  override init() {
    super.init()
    panel.title = "THUlink · 自动续登"
    panel.titleVisibility = .hidden
    panel.titlebarAppearsTransparent = true
    panel.isMovable = false
    panel.isReleasedWhenClosed = false
    panel.isRestorable = false
    let root = panel.contentView!
    let logo = NSImageView(image: NSApp.applicationIconImage)
    logo.imageScaling = .scaleProportionallyUpOrDown
    let title = NSTextField(labelWithString: "设置自动续登")
    title.font = .systemFont(ofSize: 20, weight: .semibold)
    let domain = NSTextField(labelWithString: "清华统一身份认证  ·  id.tsinghua.edu.cn")
    domain.textColor = .secondaryLabelColor
    let accountTitle = NSTextField(labelWithString: "清华账号")
    let passwordTitle = NSTextField(labelWithString: "统一认证密码")
    let note = NSTextField(
      wrappingLabelWithString:
        "账号和密码保存在本机钥匙串，仅用于同步时登录学校系统。\n遇到额外验证时会暂停续登。请仅在个人 Mac 上开启。")
    note.textColor = .secondaryLabelColor
    note.font = .systemFont(ofSize: 13)
    user.placeholderString = "学号、工作证号或账号"
    password.placeholderString = "请输入统一认证密码"
    for (field, label) in [(user, accountTitle), (password, passwordTitle)] {
      label.font = .systemFont(ofSize: 13, weight: .medium)
      field.setAccessibilityLabel(label.stringValue)
      field.controlSize = .large
      field.font = .systemFont(ofSize: 14)
      field.bezelStyle = .roundedBezel
      field.usesSingleLineMode = true
      field.cell?.isScrollable = true
      field.delegate = self
    }
    for button in [save, dismiss] {
      button.target = self
      button.controlSize = .large
      button.bezelStyle = .rounded
    }
    save.isEnabled = false
    save.bezelColor = NSColor(calibratedRed: 0.40, green: 0.31, blue: 0.82, alpha: 1)
    save.action = #selector(confirm)
    save.keyEquivalent = "\r"
    dismiss.action = #selector(cancel)
    dismiss.keyEquivalent = "\u{1b}"
    for v in [
      logo, title, domain, accountTitle, user, passwordTitle, password, note, dismiss, save,
    ] {
      v.translatesAutoresizingMaskIntoConstraints = false
      root.addSubview(v)
    }
    let margin: CGFloat = 28
    for row in [accountTitle, user, passwordTitle, password, note] {
      NSLayoutConstraint.activate([
        row.leadingAnchor.constraint(equalTo: root.leadingAnchor, constant: margin),
        row.trailingAnchor.constraint(equalTo: root.trailingAnchor, constant: -margin),
      ])
    }
    NSLayoutConstraint.activate([
      logo.leadingAnchor.constraint(equalTo: root.leadingAnchor, constant: margin - 4),
      logo.topAnchor.constraint(equalTo: root.topAnchor, constant: 24),
      logo.widthAnchor.constraint(equalToConstant: 52),
      logo.heightAnchor.constraint(equalToConstant: 52),
      title.topAnchor.constraint(equalTo: logo.topAnchor, constant: 2),
      title.leadingAnchor.constraint(equalTo: logo.trailingAnchor, constant: 10),
      domain.topAnchor.constraint(equalTo: title.bottomAnchor, constant: 3),
      domain.leadingAnchor.constraint(equalTo: title.leadingAnchor),
      accountTitle.topAnchor.constraint(equalTo: logo.bottomAnchor, constant: 19),
      user.topAnchor.constraint(equalTo: accountTitle.bottomAnchor, constant: 7),
      user.heightAnchor.constraint(equalToConstant: 30),
      passwordTitle.topAnchor.constraint(equalTo: user.bottomAnchor, constant: 16),
      password.topAnchor.constraint(equalTo: passwordTitle.bottomAnchor, constant: 7),
      password.heightAnchor.constraint(equalToConstant: 30),
      note.topAnchor.constraint(equalTo: password.bottomAnchor, constant: 16),
      save.trailingAnchor.constraint(equalTo: root.trailingAnchor, constant: -margin),
      save.bottomAnchor.constraint(equalTo: root.bottomAnchor, constant: -24),
      save.widthAnchor.constraint(greaterThanOrEqualToConstant: 110),
      dismiss.trailingAnchor.constraint(equalTo: save.leadingAnchor, constant: -12),
      dismiss.centerYAnchor.constraint(equalTo: save.centerYAnchor),
      dismiss.widthAnchor.constraint(greaterThanOrEqualToConstant: 82),
    ])
    panel.initialFirstResponder = user
    user.nextKeyView = password
    password.nextKeyView = save
    save.nextKeyView = dismiss
    dismiss.nextKeyView = user
  }

  func present(on parent: NSWindow, completion: @escaping (SchoolCredentials) -> Void) {
    parent.beginSheet(panel) { [self] response in
      defer {
        password.stringValue = ""
        user.stringValue = ""
      }
      guard response == .OK, input.valid else { return }
      completion(input)
    }
    panel.makeFirstResponder(user)
  }

  private var input: SchoolCredentials {
    SchoolCredentials(
      username: user.stringValue.trimmingCharacters(in: .whitespacesAndNewlines),
      password: password.stringValue)
  }
  func controlTextDidChange(_ notification: Notification) { save.isEnabled = input.valid }
  @objc private func confirm() {
    guard input.valid else { return }
    panel.sheetParent?.endSheet(panel, returnCode: .OK)
  }
  @objc private func cancel() { panel.sheetParent?.endSheet(panel, returnCode: .cancel) }
}
