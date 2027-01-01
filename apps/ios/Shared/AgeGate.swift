import DeclaredAgeRange
import SwiftUI
import UIKit

/// Zolvery is for players 13 and older. Where the law has Apple share an age range,
/// the app and its extension ask for one before showing anything. The range stays in memory.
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

  /// Written only when the extension can't run the check itself. `asked` means it sent
  /// the player to the app, and `done` that the app then let them through.
  static let fallback = "ageFallback"
  static let asked = Data("asked".utf8)
  static let done = Data("done".utf8)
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

  private let source: AgeSource?
  private let surface: Surface
  private let vault: Vault
  private var running = false

  convenience init(surface: Surface, vault: Vault) {
    self.init(surface: surface, vault: vault, source: AgeGate.standard())
  }

  /// Without a source nothing applies.
  init(surface: Surface, vault: Vault, source: AgeSource?) {
    self.surface = surface
    self.vault = vault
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
    guard await source.applies() else {
      if vault.read(Age.fallback) != nil { vault.write(Age.fallback, nil) }
      return settle(.passed)
    }
    await prepare?()
    var next = Age.judge(await source.ask(in: host()))
    let kept = vault.read(Age.fallback)
    switch (surface, next) {
    case (.chat, .failed):
      if kept == Age.done {
        next = .passed
      } else {
        vault.write(Age.fallback, Age.asked)
        next = .needsApp
      }
    case (.app, .passed) where kept != nil:
      vault.write(Age.fallback, Age.done)
    case (_, .tooYoung) where kept != nil:
      vault.write(Age.fallback, nil)
    default: break
    }
    settle(next)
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
