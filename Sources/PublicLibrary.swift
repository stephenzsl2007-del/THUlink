import Foundation
import ImageIO

// Public availability only. No account, website data store, cookies or downloads.
// Only the application's fixed library host and validated section IDs are used.
private final class NoLibraryRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping @Sendable (URLRequest?) -> Void
  ) { completionHandler(nil) }
}

@MainActor final class PublicLibrary {
  typealias Row = [String: Any]
  enum Failure: Error { case invalid }
  private let session: URLSession
  private let origin = "https://seat.lib.tsinghua.edu.cn"
  private let names = ["北馆", "西馆", "文科图书馆", "法律图书馆", "美术图书馆", "金融图书馆"]
  private var floors: [String: (Date, [[String: String]])] = [:]
  private var checkingLevels = Set<String>()
  private var sections: [String: (Date, [Row])] = [:]
  private var hours: [String: (Date, [Row])] = [:]
  private var maps: [String: (Date, String)] = [:]
  private var numbers: [String: (Date, Row)] = [:]
  private(set) var requests = 0
  private let formatter: DateFormatter = {
    let fmt = DateFormatter()
    fmt.locale = Locale(identifier: "en_US_POSIX")
    fmt.timeZone = TimeZone(identifier: "Asia/Shanghai")
    fmt.dateFormat = "yyyy-MM-dd HH:mm"
    return fmt
  }()
  init() {
    // Ship the public floor directory (no counts or seat information). Revalidate
    // in the background when opened so even a cold launch has working controls.
    if let url = Bundle.main.url(
      forResource: "library-floors", withExtension: "json", subdirectory: "Web"),
      let data = try? Data(contentsOf: url),
      let catalog = try? JSONDecoder().decode([String: [[String: String]]].self, from: data)
    {
      for (branch, rows) in catalog { floors[branch] = (.distantPast, rows) }
    }
    let cfg = URLSessionConfiguration.ephemeral
    cfg.httpCookieStorage = nil
    cfg.httpShouldSetCookies = false
    cfg.urlCredentialStorage = nil
    cfg.urlCache = nil
    cfg.requestCachePolicy = .reloadIgnoringLocalCacheData
    cfg.timeoutIntervalForRequest = 9
    cfg.timeoutIntervalForResource = 13
    session = URLSession(configuration: cfg, delegate: NoLibraryRedirect(), delegateQueue: nil)
  }
  deinit { session.invalidateAndCancel() }
  func invalidateAvailability() {
    sections.removeAll()
    numbers.removeAll()
  }
  private func digits(_ id: String) -> Bool {
    id.range(of: "^[1-9][0-9]{0,12}$", options: .regularExpression) != nil
  }
  private func id(_ value: Any?) -> String? {
    guard let name = (value as? String) ?? (value as? NSNumber)?.stringValue, digits(name) else {
      return nil
    }
    return name
  }
  private func label(_ value: Any?) -> String? {
    guard let raw = value as? String else { return nil }
    let name = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !name.isEmpty, name.count <= 100, !name.contains("<"),
      name.rangeOfCharacter(from: .controlCharacters) == nil
    else { return nil }
    return name
  }
  private func integer(_ v: Any?) -> Int? {
    Int((v as? String) ?? (v as? NSNumber)?.stringValue ?? "")
  }
  private func stamp(_ d: Date = Date()) -> Int { Int(d.timeIntervalSince1970 * 1000) }
  func day(_ tomorrow: Bool) -> String {
    String(formatter.string(from: Date().addingTimeInterval(tomorrow ? 86400 : 0)).prefix(10))
  }
  private func get(_ path: String, query: [URLQueryItem] = []) async throws -> Data {
    try Task.checkCancellation()
    guard var parts = URLComponents(string: origin + path) else { throw Failure.invalid }
    if !query.isEmpty { parts.queryItems = query }
    guard let url = parts.url else { throw Failure.invalid }
    requests += 1
    let (data, resp) = try await session.data(from: url)
    try Task.checkCancellation()
    guard let http = resp as? HTTPURLResponse, http.statusCode == 200, http.url == url,
      data.count < 8_000_000
    else { throw Failure.invalid }
    return data
  }
  private func list(_ path: String, query: [URLQueryItem] = [], children: Bool = false) async throws
    -> [Row]
  {
    let bytes = try await get("/api.php/" + path, query: query)
    let root = try JSONSerialization.jsonObject(with: bytes) as? Row
    let data = (root?["data"] as? Row)?["list"]
    guard let rows = (children ? (data as? Row)?["childArea"] : data) as? [Row] else {
      throw Failure.invalid
    }
    return rows
  }
  func overview() async throws -> Row {
    let html = try await get("/home/web/f_second")
    let text = String(decoding: html, as: UTF8.self)
      .replacingOccurrences(
        of: "<[^>]*>|[\\s\\u200b]|&nbsp;", with: "", options: .regularExpression)
    var counts = [Row]()
    for (key, name) in zip(CampusService.branches, names) {
      let regexp = try NSRegularExpression(
        pattern: name + "(?:[(（][^()（）]{1,20}[)）])?今日剩余[：:]?([0-9]+)[,，]总量[：:]?([0-9]+)")
      let s = text as NSString
      if let match = regexp.firstMatch(in: text, range: NSRange(location: 0, length: s.length)),
        let free = Int(s.substring(with: match.range(at: 1))),
        let total = Int(s.substring(with: match.range(at: 2))),
        total > 0, free <= total
      {
        counts.append(["id": key, "free": free, "total": total])
      }
    }
    guard !counts.isEmpty else { throw Failure.invalid }
    return ["source": "capacity", "counts": counts, "time": stamp()]
  }
  private func levels(_ branch: String, force: Bool) async throws -> [[String: String]] {
    if !force, let cached = floors[branch] {
      if Date().timeIntervalSince(cached.0) > 900 && checkingLevels.insert(branch).inserted {
        Task { @MainActor in
          defer { checkingLevels.remove(branch) }
          _ = try? await self.loadLevels(branch)
        }
      }
      return cached.1
    }
    return try await loadLevels(branch)
  }
  private func loadLevels(_ branch: String) async throws -> [[String: String]] {
    let rows = try await list("areas/" + branch, children: true)
    let values = rows.compactMap { item -> [String: String]? in
      guard integer(item["isValid"]) == 1, let key = id(item["id"]), let name = label(item["name"])
      else { return nil }
      return ["id": key, "name": name]
    }
    floors[branch] = (Date(), values)
    return values
  }
  func areas(_ branch: String, tomorrow: Bool, floor: String, force: Bool = false) async throws
    -> Row
  {
    guard CampusService.branches.contains(branch) else { throw Failure.invalid }
    let date = day(tomorrow)
    let levels = try await levels(branch, force: force && floor.isEmpty)
    var result: Row = [
      "source": "capacity", "branch": branch, "date": date, "floors": levels, "sections": [Row](),
      "time": stamp(),
    ]
    if floor.isEmpty { return result }
    guard digits(floor), let level = levels.first(where: { $0["id"] == floor }),
      let name = level["name"]
    else {
      throw Failure.invalid
    }
    let key = branch + ":" + floor + ":" + date
    let snapshot: (Date, [Row])
    if !force, let cached = sections[key], Date().timeIntervalSince(cached.0) < 30 {
      snapshot = cached
    } else {
      let rows = try await list("areas/" + floor + "/date/" + date, children: true)
      let areas = rows.compactMap { entry -> Row? in
        guard integer(entry["isValid"]) == 1, let number = id(entry["id"]),
          let section = label(entry["name"]),
          let total = integer(entry["TotalCount"]), let used = integer(entry["UnavailableSpace"]),
          total > 0, used >= 0, used <= total
        else { return nil }
        return ["id": number, "name": section, "free": total - used, "total": total, "floor": name]
      }
      snapshot = (Date(), areas)
      sections = sections.filter { Date().timeIntervalSince($0.value.0) < 30 }
      sections[key] = snapshot
      if force {
        numbers.removeAll()
        hours.removeAll()
      }
    }
    result["sections"] = snapshot.1
    result["time"] = stamp(snapshot.0)
    result["floor"] = floor
    return result
  }
  // The official seat3 layout uses a 1366 x 768 canvas with percentage
  // rectangles. Cache only the static public plan, never availability colors.
  func seatPlan(_ section: String) async throws -> String {
    guard digits(section) else { throw Failure.invalid }
    if let cached = maps[section], Date().timeIntervalSince(cached.0) < 1800 { return cached.1 }
    let data = try await get("/Public/home/images/web/area/" + section + "/seat-free.jpg")
    guard data.count <= 4_000_000, let image = CGImageSourceCreateWithData(data as CFData, nil),
      CGImageSourceGetCount(image) == 1,
      let type = CGImageSourceGetType(image) as String?,
      let mime = ["public.jpeg": "image/jpeg", "public.png": "image/png"][type],
      let info = CGImageSourceCopyPropertiesAtIndex(image, 0, nil) as? [CFString: Any],
      let width = info[kCGImagePropertyPixelWidth] as? Int,
      let height = info[kCGImagePropertyPixelHeight] as? Int,
      (320...8192).contains(width), (180...8192).contains(height),
      width * height <= 20_000_000
    else { throw Failure.invalid }
    let source = "data:" + mime + ";base64," + data.base64EncodedString()
    if maps.count >= 6, let key = maps.min(by: { $0.value.0 < $1.value.0 })?.key { maps[key] = nil }
    maps[section] = (Date(), source)
    return source
  }
  func seatGeometry(_ rows: [Row], section: String) -> [Row] {
    rows.compactMap { row in
      func coord(_ key: String) -> Double? {
        if let n = row[key] as? NSNumber { return n.doubleValue }
        return Double(row[key] as? String ?? "")
      }
      guard id(row["area"]) == section, let name = label(row["name"]), let number = id(row["id"]),
        let x = coord("point_x"), let y = coord("point_y"), let w = coord("width"),
        let h = coord("height"),
        x >= 0, y >= 0, w > 0, h > 0, x + w <= 100.01, y + h <= 100.01, w <= 15, h <= 20
      else { return nil }
      let status = integer(row["status"])
      let state = status == 1 ? "free" : (status == 4 ? "repair" : "unavailable")
      var seat: Row = ["name": name, "x": x, "y": y, "w": w, "h": h, "state": state]
      if status == 1 { seat["id"] = number }
      return seat
    }
  }
  func spaces(_ section: String, date: String, tomorrow: Bool) async throws -> Row {
    guard digits(section), date == day(tomorrow) else { throw Failure.invalid }
    let key = section + ":" + date
    if let cached = numbers[key], Date().timeIntervalSince(cached.0) < 15 { return cached.1 }
    var result: Row = [
      "source": "spaces", "section": section, "date": date, "spots": [String](), "time": stamp(),
    ]
    let periods: [Row]
    if let cached = hours[section], Date().timeIntervalSince(cached.0) < 180,
      cached.1.contains(where: { $0["day"] as? String == date })
    {
      periods = cached.1
    } else {
      periods = try await list("areadays/" + section)
      hours = hours.filter { Date().timeIntervalSince($0.value.0) < 180 }
      hours[section] = (Date(), periods)
    }
    guard let slot = periods.first(where: { $0["day"] as? String == date }),
      let segment = id(slot["id"])
    else {
      result["closed"] = true
      return result
    }
    func clock(_ name: String) throws -> String {
      guard let value = (slot[name] as? Row)?["date"] as? String else { throw Failure.invalid }
      let time = String(value.dropFirst(11).prefix(5))
      guard time.range(of: "^(?:[01][0-9]|2[0-3]):[0-5][0-9]$", options: .regularExpression) != nil
      else { throw Failure.invalid }
      return time
    }
    let start = try clock("startTime")
    let end = try clock("endTime")
    let from = tomorrow ? start : max(start, String(formatter.string(from: Date()).suffix(5)))
    if from >= end {
      result["closed"] = true
      return result
    }
    let info = [
      ("area", section), ("segment", segment), ("day", date), ("startTime", from), ("endTime", end),
    ]
    let rows = try await list(
      "spaces_old", query: info.map { URLQueryItem(name: $0.0, value: $0.1) })
    let choices = rows.compactMap { row -> [String: String]? in
      guard row["area"] == nil || id(row["area"]) == section, integer(row["status"]) == 1,
        let seat = id(row["id"]), let name = label(row["name"])
      else { return nil }
      return ["id": seat, "name": name]
    }
    let spots = Set(choices.compactMap { $0["name"] }).sorted {
      $0.localizedStandardCompare($1) == .orderedAscending
    }
    result.merge([
      "segment": segment, "from": from, "end": end, "spots": spots, "choices": choices,
      "geometry": seatGeometry(rows, section: section),
      "time": stamp(),
    ]) { _, new in new }
    numbers = numbers.filter { Date().timeIntervalSince($0.value.0) < 15 }
    numbers[key] = (Date(), result)
    return result
  }
}
