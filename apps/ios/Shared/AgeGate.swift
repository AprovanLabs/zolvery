import DeclaredAgeRange
import SwiftUI
import UIKit

/// Zolvery is for players 13 and older. Where the law has Apple share an age range,
/// the app and its Messages extension ask for one before showing anything, and the widget
/// waits for the app. The range stays in memory.
enum Age {
  static let least = 13
  static let adult = 18

  enum Answer: Equatable {
    case range(lower: Int?)
    case declined
    case failed
  }

  enum State: Equatable {
    case checking, passed, tooYoung, failed
    /// The extension couldn't ask, so the app has to.
    case needsApp
  }

  /// Whether a declared range starts under the least age. Apple may use bands of its own.
  static func tooYoung(lower: Int?) -> Bool { (lower ?? 0) < least }

  static func judge(_ a: Answer) -> State {
    switch a {
    case .range(let lower): tooYoung(lower: lower) ? .tooYoung : .passed
    case .declined: .passed
    case .failed: .failed
    }
  }

  /// Written only when an extension can't run the check itself. `asked` means it waits
  /// for the app, and `done` that the app then let the player through.
  static let fallback = "ageFallback"
  static let asked = Data("asked".utf8)
  static let done = Data("done".utf8)
  #if DEBUG
    /// A fixed answer the app leaves for the widget, which launch settings don't reach.
    static let given = "ageGiven"
  #endif

  /// Where a check runs. A widget has no screen for the system's sheet.
  enum Place { case app, chat, widget }
}

/// Where age answers come from.
@MainActor
protocol AgeSource {
  func applies() async -> Bool
  func ask(in host: UIViewController?) async -> Age.Answer
}

/// Holds everything back until the age check is over.
@MainActor
final class AgeGate: ObservableObject {
  @Published private(set) var state: Age.State
  /// Runs once, when a check lets the player through.
  var passed: (() -> Void)?
  /// The view controller the system's sheet appears over.
  var host: () -> UIViewController? = { nil }
  /// Makes room before the system's sheet appears.
  var prepare: (() async -> Void)?
  /// In the app: whether a widget on the Home Screen waits on this check.
  var awaited: (() async -> Bool)?
  /// Runs when what extensions may rely on has changed.
  var changed: (() -> Void)?

  private let source: AgeSource?
  private let place: Age.Place
  private let vault: Vault
  private var running = false
  /// Whether this launch's check applied and let the player through.
  private var cleared = false

  convenience init(_ place: Age.Place, vault: Vault) {
    self.init(place, vault: vault, source: AgeGate.standard())
  }

  /// Without a source nothing applies.
  init(_ place: Age.Place, vault: Vault, source: AgeSource?) {
    self.place = place
    // The widget reads only its own group.
    self.vault = vault.forWidget
    self.source = source
    state = source == nil ? .passed : .checking
  }

  var open: Bool { state == .passed }

  static func standard() -> AgeSource? {
    #if DEBUG
      if let given = ProcessInfo.processInfo.environment["ZOLVERY_AGE"] { return GivenAge(given) }
    #endif
    if #available(iOS 26.2, *) { return AppleAge() }
    return nil
  }

  /// Checks once per launch. After a failure it checks again.
  func run() async {
    guard let source, !running, state != .passed, state != .tooYoung else { return }
    running = true
    defer { running = false }
    state = .checking
    let was = vault.read(Age.fallback)
    defer { if vault.read(Age.fallback) != was { changed?() } }
    let applies = await source.applies()
    // Apple may not answer inside a widget, so a widget goes by what the app found.
    guard applies || (place == .widget && was != nil) else {
      if was != nil { vault.write(Age.fallback, nil) }
      return settle(.passed)
    }
    await prepare?()
    var next = place == .widget ? .failed : Age.judge(await source.ask(in: host()))
    var kept = vault.read(Age.fallback)
    if place == .app, kept == nil, await awaited?() == true {
      vault.write(Age.fallback, Age.asked)
      kept = Age.asked
    }
    switch (place, next) {
    case (.chat, .failed), (.widget, .failed):
      if kept == Age.done {
        next = .passed
      } else {
        if kept != Age.asked { vault.write(Age.fallback, Age.asked) }
        next = .needsApp
      }
    case (.app, .passed) where kept != nil && kept != Age.done:
      vault.write(Age.fallback, Age.done)
    case (_, .tooYoung) where kept != nil && kept != Age.asked:
      vault.write(Age.fallback, Age.asked)
    default: break
    }
    cleared = next == .passed
    settle(next)
  }

  /// Answers a widget that began waiting after this launch's check was over.
  func answerWaiting() {
    guard place == .app, cleared, vault.read(Age.fallback) == Age.asked else { return }
    vault.write(Age.fallback, Age.done)
    changed?()
  }

  private func settle(_ s: Age.State) {
    state = s
    if s == .passed { passed?() }
  }
}

/// The value of `task`, or nil when it takes longer than `seconds`.
@MainActor
func soon<T>(_ seconds: Double, _ task: Task<T?, Never>) async -> T? {
  await withCheckedContinuation { c in
    var done = false
    let finish: @MainActor (T?) -> Void = { v in
      if done { return }
      done = true
      c.resume(returning: v)
    }
    Task { finish(await task.value) }
    Task {
      try? await Task.sleep(nanoseconds: UInt64(seconds * 1e9))
      finish(nil)
    }
  }
}

@available(iOS 26.2, *)
@MainActor
struct AppleAge: AgeSource {
  func applies() async -> Bool {
    // Apple answers from the device. A hang here would hold up every launch.
    await soon(8, Task { await AppleAge.required() }) ?? false
  }

  private static func required() async -> Bool? {
    // Eligibility comes first. Without an Apple Account, as on a simulator, it is false or
    // fails, while `requiredRegulatoryFeatures` alone can list everything.
    guard (try? await AgeRangeService.shared.isEligibleForAgeFeatures) == true else { return false }
    #if compiler(>=6.3)
      if #available(iOS 26.4, *),
        let needs = try? await AgeRangeService.shared.requiredRegulatoryFeatures
      {
        return needs.contains(.declaredAgeRangeRequired)
      }
    #endif
    return true
  }

  func ask(in host: UIViewController?) async -> Age.Answer {
    guard var from = host else { return .failed }
    while let next = from.presentedViewController { from = next }
    do {
      switch try await AgeRangeService.shared.requestAgeRange(
        ageGates: Age.least, Age.adult, in: from)
      {
      case .sharing(let r): return .range(lower: r.lowerBound)
      case .declinedSharing: return .declined
      @unknown default: return .declined
      }
    } catch {
      // iOS 27 names this case. The iOS 26 SDK can't.
      if let e = error as? AgeRangeService.Error, String(describing: e) == "declinedOnboarding" {
        return .declined
      }
      return .failed
    }
  }
}

#if DEBUG
  /// A fixed answer for UI tests: an age, `declined`, or `fail`.
  @MainActor
  struct GivenAge: AgeSource {
    let given: String
    init(_ given: String) { self.given = given }
    func applies() async -> Bool { true }
    func ask(in host: UIViewController?) async -> Age.Answer {
      if given == "declined" { return .declined }
      guard let n = Int(given) else { return .failed }
      return .range(lower: n < Age.least ? nil : n)
    }
  }
#endif
