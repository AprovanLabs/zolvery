import SwiftUI

#if os(watchOS)
  import WatchKit
#endif

// What only a watch has. The same screens build on a Mac without it.

extension WatchFeel {
  @MainActor func play() {
    #if os(watchOS)
      let kind: WKHapticType
      switch self {
      case .none: return
      case .select: kind = .click
      case .move: kind = .start
      case .good: kind = .directionUp
      case .nope: kind = .retry
      case .turn: kind = .notification
      case .won: kind = .success
      case .lost: kind = .failure
      case .drawn: kind = .stop
      }
      WKInterfaceDevice.current().play(kind)
    #endif
  }
}

extension ToolbarItemPlacement {
  static var corner: ToolbarItemPlacement {
    #if os(watchOS)
      .topBarTrailing
    #else
      .primaryAction
    #endif
  }
}

extension View {
  /// Reports each detent of the Digital Crown.
  func crown(_ turned: @escaping (Int) -> Void) -> some View { modifier(Crown(turned: turned)) }

  /// A double tap of the fingers presses this button.
  @ViewBuilder func doubleTap(_ on: Bool) -> some View {
    #if os(watchOS)
      handGestureShortcut(.primaryAction, isEnabled: on)
    #else
      self
    #endif
  }

  @ViewBuilder func inlineTitle() -> some View {
    #if os(watchOS)
      navigationBarTitleDisplayMode(.inline)
    #else
      self
    #endif
  }
}

private struct Crown: ViewModifier {
  let turned: (Int) -> Void
  @State private var value = 0.0
  @State private var at = 0
  @FocusState private var focused: Bool

  func body(content: Content) -> some View {
    #if os(watchOS)
      content
        .focusable()
        .focused($focused)
        .focusEffectDisabled()
        .digitalCrownRotation(
          $value, from: -10000, through: 10000, by: 1, sensitivity: .low,
          isContinuous: false, isHapticFeedbackEnabled: true
        )
        .digitalCrownAccessory(.hidden)
        .onChange(of: value) { _, now in
          let step = Int(now.rounded())
          guard step != at else { return }
          turned(step - at)
          at = step
        }
        .task(id: focused) {
          // Focus set while a screen slides in or a dialog closes is lost.
          guard !focused else { return }
          try? await Task.sleep(nanoseconds: 500_000_000)
          if !Task.isCancelled { focused = true }
        }
    #else
      content
    #endif
  }
}
