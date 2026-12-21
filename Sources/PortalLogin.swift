import Cocoa
import WebKit

// A normal read may use the school's single sign-on. The optional password
// path is limited to the exact, top-level Tsinghua authentication form.
@MainActor extension Portal {
  // These are redirect origins only. The password form has a narrower rule below.
  func isRenewalHost(_ host: String?) -> Bool {
    if host == "id.tsinghua.edu.cn" { return true }
    switch kind {
    case "learn": return host == "learn.tsinghua.edu.cn"
    case "info": return host == "info.tsinghua.edu.cn"
    case "seats": return host == "seat.lib.tsinghua.edu.cn"
    case "rooms": return host == "cab.lib.tsinghua.edu.cn"
    case "registrar":
      if Self.studentView(start) { return host == "learn.tsinghua.edu.cn" }
      return host == "info.tsinghua.edu.cn" || host == "zhjw.cic.tsinghua.edu.cn"
        || (vpn && (host == "webvpn.tsinghua.edu.cn" || host == "oauth.tsinghua.edu.cn"))
    default: return false
    }
  }
  static func secureSeatReturn(_ request: URLRequest, from page: URL?) -> URL? {
    guard let page, isSchool(page), page.host == "id.tsinghua.edu.cn",
      request.httpMethod == "GET", request.httpBody == nil, request.httpBodyStream == nil,
      let url = request.url, url.scheme == "http", url.host == "seat.lib.tsinghua.edu.cn",
      url.port == nil || url.port == 80, url.user == nil, url.password == nil,
      url.path == "/api/id_tsinghua_callback", url.fragment == nil,
      var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)
    else { return nil }
    parts.scheme = "https"
    parts.port = nil
    guard let upgraded = parts.url, isSchool(upgraded), upgraded.host == url.host else {
      return nil
    }
    return upgraded
  }

  // Normal university sign-in routes. WebKit follows the redirects in the
  // same private school profile as Learn and INFO. Never copy login cookies.
  func followLibraryLogin(expired: Bool = false) -> Bool {
    guard !closed, !web.isLoading, let page = web.url, Self.isSchool(page),
      trustedRoute
    else { return false }
    if kind == "seats", page.host == "seat.lib.tsinghua.edu.cn",
      expired || page.path.hasPrefix("/home/") || page.path.hasPrefix("/user/index/index")
        || page.path == "/"
    {
      if !libraryRedirected {
        libraryRedirected = true
        status("正在通过学校统一认证连接图书馆座位…")
        web.load(
          URLRequest(
            url: URL(
              string: "https://seat.lib.tsinghua.edu.cn/cas/index.php?callback="
                + CampusService.seatRecords)!))
        return true
      }
      if !returnedToRecords {
        returnedToRecords = true
        openHome()
        return true
      }
    }
    if kind == "rooms", page.host == "cab.lib.tsinghua.edu.cn", page.path == "/",
      expired, !libraryRedirected
    {
      libraryRedirected = true
      status("正在通过学校统一认证连接研读间…")
      follow(Self.roomSignIn, args: [:])
      return true
    }
    return false
  }

  static let roomSignIn = """
    if (window !== top || location.origin !== 'https://cab.lib.tsinghua.edu.cn' || location.pathname !== '/') return false;
    const origin = location.origin;
    const query = new URLSearchParams({finalAddress:origin,errPageUrl:origin+'/#/error',manager:'false',consoleType:'16'});
    const res = await fetch('/ic-web/auth/address?'+query,{mode:'same-origin',credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)});
    if (!res.ok) return false;
    const {code,data}=await res.json();
    if (code!==0 || typeof data!=='string' || location.origin!==origin) return false;
    const target=new URL(data,origin);
    if (target.username || target.password || ![origin,'https://id.tsinghua.edu.cn'].includes(target.origin)) return false;
    location.assign(target.href);
    return true;
    """

  static func isLoginForm(_ url: URL?) -> Bool {
    guard let url, isSchool(url), url.host == "id.tsinghua.edu.cn",
      url.fragment == nil
    else { return false }
    return url.path.range(
      of: #"^/do/off/ui/auth/login/form/[A-Fa-f0-9]{32}(/[0-9])?/?$"#,
      options: .regularExpression) != nil
  }
  static func allowsIdentityPost(_ destination: URL, credentialPage: Bool, trusted: Bool) -> Bool {
    guard trusted, isSchool(destination) else { return false }
    if credentialPage {
      return destination.absoluteString == "https://id.tsinghua.edu.cn/do/off/ui/auth/login/check"
    }
    return true
  }
  static let learnSignIn = """
    if (window !== top || location.origin !== 'https://learn.tsinghua.edu.cn'
        || location.pathname !== '/f/login') return false;
    const link = Array.from(document.querySelectorAll('button,a,input[type=button],span,div'))
      .find(el => el.getBoundingClientRect().height > 0 && (el.innerText || el.value || '').trim() === '登录');
    if (!link || document.querySelector('input[type=password]')) return false;
    const r=link.getBoundingClientRect(), hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    if (!hit || !link.contains(hit)) return false;
    hit.click();
    return true;
    """

  // No form serialization. The official sign-in button handles the school's
  // authentication. Never select trust/consent, fill a challenge or retry.
  static let loginForm = #"""
    if (window !== top || !isSecureContext || location.origin !== 'https://id.tsinghua.edu.cn'
        || location.href !== expected || !/^\/do\/off\/ui\/auth\/login\/form\/[A-Fa-f0-9]{32}(\/[0-9])?\/?$/.test(location.pathname)
        || location.hash) return false;
    const form = document.querySelector('form#theform');
    if (!form || form.method !== 'post' || form.action !== 'https://id.tsinghua.edu.cn/do/off/ui/auth/login/check'
        || (form.target && form.target !== '_self')) return false;
    const visible = el => el && el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible';
    const name = form.querySelector('input#i_user[type=text]');
    const secret = form.querySelector('input#i_pass[type=password]');
    const login = Array.from(form.querySelectorAll('a.btn-primary,button.btn-primary'))
      .filter(e=>visible(e) && /^(登录|login|sign in)$/i.test(e.innerText.replace(/\s+/g,' ').trim()));
    if (!visible(name) || !visible(secret) || login.length !== 1 || name.form !== form || secret.form !== form
        || name.disabled || (name.readOnly && !name.value) || secret.disabled || secret.readOnly || secret.value !== ''
        || login[0].matches(':disabled,.disabled,[aria-disabled=true]')
        || Array.from(form.querySelectorAll('input:not([type=hidden])')).some(el =>
          el!==name && el!==secret && visible(el) && !(el.type==='checkbox' && el.name==='singleLogin'))
        || /验证码|动态码|密码不正确|多次失败|双因子|登录失败|captcha|verification code|incorrect password/i.test(form.innerText)) return false;
    if (checkOnly) return true;
    // A trusted browser can arrive with the school account already filled.
    // Match it in place, without exporting the value or switching accounts.
    const prefilled = name.value !== '';
    if (prefilled && name.value !== username) return false;
    for (const [input,value] of [[name, username], [secret,password]]) {
      if (input === name && prefilled) continue;
      if (input === secret && name.value !== username) return false;
      input.value = value;
      input.dispatchEvent(new Event('input', {bubbles:true}));
      input.dispatchEvent(new Event('change', {bubbles:true}));
    }
    if (form.action !== 'https://id.tsinghua.edu.cn/do/off/ui/auth/login/check'
        || form.method !== 'post' || (form.target && form.target !== '_self')
        || name.value !== username || location.href !== expected || !form.contains(login[0])) {
      secret.value = ''; if (!prefilled) name.value = ''; return false;
    }
    login[0].click();
    return true;
    """#

  func eligibleForm() async -> Bool {
    guard let page = web.url, Self.isLoginForm(page), !closed, !web.isLoading,
      web.hasOnlySecureContent
    else { return false }
    let valid: Bool = await withCheckedContinuation { continuation in
      web.callAsyncJavaScript(
        Self.loginForm, arguments: ["checkOnly": true, "expected": page.absoluteString], in: nil,
        in: .defaultClient
      ) { result in
        continuation.resume(returning: (try? result.get() as? Bool) == true)
      }
    }
    return valid && web.url == page && !web.isLoading && !closed
  }

  func tryRenewal(expired: Bool) -> Bool {
    guard automatic, !closed, let renewal, let page = web.url, Self.isSchool(page),
      !didTryLogin, trustedRoute, !didVisitIdentity
    else { return false }
    if (kind == "learn" || Self.studentView(start)) && page.host == "learn.tsinghua.edu.cn" {
      if !didOpenHome && (expired || page.path == "/") {
        didOpenHome = true
        web.load(URLRequest(url: URL(string: "https://learn.tsinghua.edu.cn/")!))
        return true
      }
      if page.path == "/f/login" && !didOpenSSO {
        didOpenSSO = true
        follow(Self.learnSignIn, args: [:])
        return true
      }
    }
    guard Self.isLoginForm(page), renewal.canAttempt else { return false }
    didVisitIdentity = true
    let snapshot = navigationSerial
    Task { @MainActor [weak self] in
      guard let self else { return }
      let ready = await self.eligibleForm()
      guard !self.closed, snapshot == self.navigationSerial else { return }
      guard ready, self.trustedRoute, self.web.url == page else {
        self.finishRefresh(nil, login: true)
        return
      }
      let account = await renewal.begin(interactive: self.allowKeychainPrompt)
      guard !self.closed, snapshot == self.navigationSerial else { return }
      guard let account, self.trustedRoute, self.web.url == page, self.web.hasOnlySecureContent,
        !self.web.isLoading, renewal.willSubmit(self.kind)
      else {
        self.finishRefresh(nil, login: true)
        return
      }
      self.didTryLogin = true
      self.credentialDocument = true
      self.follow(
        Self.loginForm,
        args: [
          "expected": page.absoluteString, "checkOnly": false, "username": account.username,
          "password": account.password,
        ])
    }
    return true
  }
  private func follow(_ script: String, args: [String: Any]) {
    let previous = navigationSerial
    web.callAsyncJavaScript(script, arguments: args, in: nil, in: .defaultClient) {
      [weak self] result in
      guard let self, !self.closed, self.navigationSerial == previous, !self.web.isLoading else {
        return
      }
      guard case .success(let moved) = result, moved as? Bool == true else {
        if case .success(let value) = result, value as? Bool == false, self.didTryLogin {
          // The second check explicitly declined to press the button.
          self.renewal?.confirmed(self.kind)
          self.didTryLogin = false
        }
        if self.automatic {
          self.finishRefresh(nil, login: true)
        } else {
          self.status("未能跳转至学校登录页，请使用上方入口重试。", error: true)
        }
        return
      }
      self.settle?.invalidate()
      self.settle = Timer.scheduledTimer(withTimeInterval: 10, repeats: false) { [weak self] _ in
        Task { @MainActor in
          guard let self, previous == self.navigationSerial, !self.web.isLoading else { return }
          if self.didTryLogin {
            self.classifySignIn()
          } else {
            self.finishRefresh(nil, login: true)
          }
        }
      }
    }
  }

  // Only report a category. Page text, account data and verification details
  // never leave the official site.
  static let signInResult = #"""
    if (window !== top || !isSecureContext || location.origin !== 'https://id.tsinghua.edu.cn') return 'interrupted';
    const text = document.body.innerText;
    if (/密码错误|密码不正确|账号或密码有误|口令错误|密码有误|密码已过期|已被锁定|登录失败|incorrect password|invalid credentials/i.test(text)) return 'rejected';
    const password = document.querySelector('input[type=password]');
    if (/验证码|动态码|人脸识别|二次验证|双因[子素]|多因[子素]|扫码确认|安全验证|身份核验|短信验证|验证方式|verification code|captcha/i.test(text)
      && (!password || (!password.value && !password.getClientRects().length))) return 'verification';
    return 'stalled';
    """#
  func classifySignIn() {
    guard !closed, trustedRoute, let page = web.url, Self.isSchool(page),
      page.host == "id.tsinghua.edu.cn", web.hasOnlySecureContent
    else {
      finishRefresh(nil, login: true)
      return
    }
    let serial = navigationSerial
    web.callAsyncJavaScript(Self.signInResult, arguments: [:], in: nil, in: .defaultClient) {
      [weak self] result in
      guard let self, !self.closed, serial == self.navigationSerial, !self.web.isLoading else {
        return
      }
      let code = (try? result.get() as? String) ?? ""
      self.loginFailure = SchoolLogin.Issue(rawValue: code) ?? .interrupted
      self.awaitingVerification = self.loginFailure == .verification
      self.finishRefresh(nil, login: true)
    }
  }

  // Confirm the signed-in UI independently of the much longer data read.
  // A login page, a bare URL, a network error or a title alone is insufficient.
  static let signedInView = #"""
    if (window !== top || !isSecureContext || document.querySelector('input[type=password]')) return false;
    const ui = document.body.innerText;
    if (/登录超时|登录失效|请重新登录|登录已过期/.test(ui)) return false;
    if (location.origin === 'https://learn.tsinghua.edu.cn' && location.pathname.startsWith('/f/wlxt/'))
      return /课程搜索/.test(ui) && /设置/.test(ui) && /我的课程|学生课程|教学日历|课程列表|课程学习|全部课程/.test(ui);
    if (location.origin === 'https://info.tsinghua.edu.cn' && location.pathname.startsWith('/f/info/'))
      return /我的工作台/.test(ui) && /校内资讯|常用服务|服务大厅|办公通知/.test(ui);
    if (location.origin === 'https://seat.lib.tsinghua.edu.cn' && location.pathname.startsWith('/user/index/book'))
      return /预约空间/.test(ui) && /开始时间/.test(ui) && /当前状态/.test(ui) && !!document.querySelector('table');
    return false;
    """#
  func checkAccessThenRead() {
    guard let renewal, renewal.status == .paused, trustedRoute,
      renewal.pendingSource == kind, let page = web.url, web.hasOnlySecureContent
    else {
      syncData()
      return
    }
    let serial = navigationSerial
    web.callAsyncJavaScript(Self.signedInView, arguments: [:], in: nil, in: .defaultClient) {
      [weak self] result in
      guard let self, !self.closed, self.navigationSerial == serial, !self.web.isLoading,
        self.web.url == page
      else { return }
      if (try? result.get() as? Bool) == true, renewal.confirmed(self.kind) {
        self.acceptedLogin = true
      }
      self.syncData()
    }
  }
}
