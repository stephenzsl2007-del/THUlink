import Cocoa
import LocalAuthentication
import Security

// Only an AppKit sheet can supply this value. Neither the dashboard nor a
// remote page has an API to read, edit or save the Keychain item.
struct SchoolCredentials: Codable, Sendable {
  let username: String
  let password: String
  var valid: Bool {
    !username.isEmpty && username.utf8.count <= 128 && !password.isEmpty
      && password.utf8.count <= 1024 && !username.contains(where: \.isWhitespace)
  }
}

struct SchoolKeychain: Sendable {
  // This locally signed Mac app uses the login keychain (no iCloud sync).
  // The student ID and password are both part of the protected value.
  let slot: UUID
  private var query: [String: Any] {
    [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "cn.local.qingxu.id.tsinghua.edu.cn",
      kSecAttrAccount as String: slot.uuidString,
    ]
  }
  func save(_ account: SchoolCredentials) -> Bool {
    guard account.valid, let bytes = try? JSONEncoder().encode(account) else { return false }
    let update = [kSecValueData as String: bytes]
    var add = query
    add[kSecAttrLabel as String] = "THUlink · 清华统一认证"
    add[kSecValueData as String] = bytes
    let result = SecItemAdd(add as CFDictionary, nil)
    if result == errSecDuplicateItem {
      return SecItemUpdate(query as CFDictionary, update as CFDictionary) == errSecSuccess
    }
    return result == errSecSuccess
  }
  func load(interactive: Bool = false) -> SchoolCredentials? {
    let context = LAContext()
    context.interactionNotAllowed = !interactive
    var read = query
    read[kSecUseAuthenticationContext as String] = context
    read[kSecReturnData as String] = true
    read[kSecMatchLimit as String] = kSecMatchLimitOne
    var item: CFTypeRef?
    guard SecItemCopyMatching(read as CFDictionary, &item) == errSecSuccess,
      let bytes = item as? Data,
      let account = try? JSONDecoder().decode(SchoolCredentials.self, from: bytes),
      account.valid
    else { return nil }
    return account
  }
  func remove() -> Bool {
    let result = SecItemDelete(query as CFDictionary)
    return result == errSecSuccess || result == errSecItemNotFound
  }
}

@MainActor final class SchoolLogin {
  private let preferences: UserDefaults
  private let slotKey = "schoolLoginItem"
  private let stateKey = "schoolLoginState"
  enum Status: String { case off, enabled, paused, locked, removal }
  static let sources: Set<String> = ["learn", "info", "registrar", "seats", "rooms"]
  enum Issue: String { case interrupted, verification, rejected, redirect, stalled }
  // A pause is a guard against duplicate password submissions. It must never
  // suppress a read with an already valid school login.
  var issue: Issue? {
    guard status == .paused, let code = preferences.string(forKey: "renewalIssue") else {
      return nil
    }
    return Issue(rawValue: code)
  }
  var pendingSource: String? {
    status == .paused ? preferences.string(forKey: "renewalSource") : nil
  }
  var canAttempt: Bool { status == .enabled || status == .locked }
  private var vault: SchoolKeychain? {
    guard let raw = preferences.string(forKey: slotKey), let id = UUID(uuidString: raw) else {
      return nil
    }
    return SchoolKeychain(slot: id)
  }
  private(set) var status: Status {
    didSet {
      preferences.set(status.rawValue, forKey: stateKey)
      if status != .paused {
        preferences.removeObject(forKey: "renewalSource")
        preferences.removeObject(forKey: "renewalIssue")
      }
    }
  }
  init(_ prefs: UserDefaults) {
    preferences = prefs
    status = Status(rawValue: prefs.string(forKey: "schoolLoginState") ?? "") ?? .off
    if vault == nil { status = .off }
  }
  func save(_ account: SchoolCredentials) async -> Bool {
    let item = vault ?? SchoolKeychain(slot: UUID())
    guard await Task.detached(priority: .userInitiated, operation: { item.save(account) }).value
    else { return false }
    preferences.set(item.slot.uuidString, forKey: slotKey)
    status = .enabled
    return true
  }
  func remove() async -> Bool {
    if let item = vault {
      status = .removal
      guard await Task.detached(priority: .userInitiated, operation: { item.remove() }).value
      else { return false }
    }
    preferences.removeObject(forKey: slotKey)
    status = .off
    return true
  }
  // A lookup, cancelled navigation or a temporary Keychain lock is not a
  // rejected password. Never prompt from a timer.
  func begin(interactive: Bool = false) async -> SchoolCredentials? {
    guard canAttempt, let item = vault else { return nil }
    let value = await Task.detached(
      priority: .utility,
      operation: {
        item.load(interactive: interactive)
      }
    ).value
    guard canAttempt, vault?.slot == item.slot else { return nil }
    status = value == nil ? .locked : .enabled
    return value
  }
  @discardableResult func willSubmit(_ source: String) -> Bool {
    guard status == .enabled, Self.sources.contains(source) else { return false }
    preferences.set(source, forKey: "renewalSource")
    preferences.set(Issue.interrupted.rawValue, forKey: "renewalIssue")
    status = .paused
    return true
  }
  func stopped(_ reason: Issue, source: String) {
    guard status == .paused, pendingSource == source else { return }
    preferences.set(reason.rawValue, forKey: "renewalIssue")
  }
  // Only a positive result from the same service can resolve an interrupted
  // attempt. After a rejection the saved password needs explicit attention.
  @discardableResult func confirmed(_ source: String) -> Bool {
    guard status == .paused, issue != .rejected,
      Self.sources.contains(source),
      pendingSource == nil || pendingSource == source
    else { return false }
    status = .enabled
    return true
  }
  func resume() {
    if vault != nil && (status == .locked || status == .paused) { status = .enabled }
  }
}

@MainActor extension SyncManager {
  func configureLogin() {
    guard !testing, allowsLoginChange, remember else { return }
    cancel()
    LoginSheet().present(on: app.window) { [weak self] account in
      guard let self, self.remember, !self.clearing else { return }
      self.modifyLogin(account)
    }
  }
  var allowsLoginChange: Bool {
    !clearing && app.portal == nil && app.operation == nil && app.window.attachedSheet == nil
  }
  func modifyLogin(_ account: SchoolCredentials?) {
    guard !testing, !clearing else { return }
    cancel()
    clearRenewalUI()
    configuringLogin = true
    Task { @MainActor in
      let ok: Bool
      if let account {
        ok = await schoolLogin.save(account)
      } else {
        ok = await schoolLogin.remove()
      }
      configuringLogin = false
      publishLogin(recover: account != nil && ok)
      app.send(
        "message",
        ok
          ? (account == nil ? "已关闭续登并删除本机钥匙串中的 THUlink 凭据。" : "已保存到本机钥匙串。同步时如需认证，将尝试续登。")
          : (account == nil ? "续登已停用，钥匙串删除失败。解锁后请重试删除。" : "未能保存到本机钥匙串，设置未更改。"))
    }
  }
  func publishLogin(recover: Bool = false, retry: Bool = false) {
    app.sendData(
      "schoolLogin",
      [
        "state": schoolLogin.status.rawValue, "recover": recover, "retry": retry,
        "issue": schoolLogin.issue?.rawValue ?? "", "pending": schoolLogin.pendingSource ?? "",
        "verification": verification?.kind ?? "",
      ])
  }
}
