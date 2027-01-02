import SwiftUI
import UIKit
import UserNotifications

@MainActor
final class Delegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
  private static var mask: UIInterfaceOrientationMask = .portrait

  /// Keeps the app upright, except while a game that also plays sideways is open.
  static func allow(_ turns: Bool) {
    let next: UIInterfaceOrientationMask = turns ? .allButUpsideDown : .portrait
    guard next != mask else { return }
    mask = next
    for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
      for window in scene.windows {
        window.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations()
      }
      if !turns { scene.requestGeometryUpdate(.iOS(interfaceOrientations: .portrait)) { _ in } }
    }
  }

  func application(
    _ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?
  ) -> UIInterfaceOrientationMask {
    Delegate.mask
  }

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    UNUserNotificationCenter.current().delegate = self
    #if ZOLVERY_WATCH
      WatchLink.shared.start(.shared)
    #endif
    return true
  }

  func application(
    _ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data
  ) {
    AppModel.shared.push.got(token)
  }

  func application(
    _ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error
  ) {
    Journal.note("no push token: \((error as NSError).code)")
    AppModel.shared.push.got(nil)
  }

  // These take completion handlers, called on the main thread. The async forms finish on
  // a background thread, where UIKit aborts the app.
  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    let table = Push.table(in: notification.request.content.userInfo)
    DispatchQueue.main.async {
      let watching = MainActor.assumeIsolated {
        let model = AppModel.shared
        Task { await model.refresh() }
        return table != nil && model.top.flatMap { Site.table(inPath: $0.host.path) } == table
      }
      done(watching ? [] : [.banner, .list, .sound, .badge])
    }
  }

  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler done: @escaping () -> Void
  ) {
    let path = Push.path(in: response.notification.request.content.userInfo)
    DispatchQueue.main.async {
      if let path { MainActor.assumeIsolated { AppModel.shared.open(path) } }
      done()
    }
  }
}

@main
struct ZolveryApp: App {
  @UIApplicationDelegateAdaptor(Delegate.self) private var delegate

  init() {
    #if DEBUG
      Launch.prepare()
    #endif
  }

  var body: some Scene {
    WindowGroup {
      #if DEBUG
        if Launch.chat {
          HarnessView()
        } else {
          RootView(model: .shared)
        }
      #else
        RootView(model: .shared)
      #endif
    }
  }
}

struct RootView: View {
  @ObservedObject var model: AppModel
  @ObservedObject var age: AgeGate

  init(model: AppModel) {
    self.model = model
    age = model.age
  }

  var body: some View {
    Group {
      if age.open {
        Tabs(model: model)
      } else {
        AgeView(gate: age)
      }
    }
    .tint(.ink)
    .preferredColorScheme(.light)
    .task { await age.run() }
    .onOpenURL { model.open(link: $0) }
    .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { a in
      if let url = a.webpageURL { model.open(link: url) }
    }
    #if ZOLVERY_WATCH
      .watchLinked()
    #endif
  }
}

private struct Tabs: View {
  @ObservedObject var model: AppModel
  @Environment(\.scenePhase) private var phase
  @State private var away = false

  var body: some View {
    TabView(selection: $model.tab) {
      stack(.games) { GamesView(model: model, browser: model.browser) }
        .tabItem { Label("Games", systemImage: "square.grid.2x2") }.tag(Tab.games)
      stack(.turns) { TurnsView(model: model, push: model.push) }
        .tabItem { Label("Your turn", systemImage: "hourglass") }.tag(Tab.turns)
        .badge(model.waiting)
      stack(.you) { YouView(model: model, push: model.push) }
        .tabItem { Label("You", systemImage: "person.crop.circle") }.tag(Tab.you)
    }
    .tint(.ink)
    .preferredColorScheme(.light)
    .task {
      await model.refresh()
      // Keeps the list of turns fresh while the app is in front.
      while !Task.isCancelled {
        try? await Task.sleep(nanoseconds: 30_000_000_000)
        if !away, model.top == nil, model.actor?.id != nil { await model.refresh() }
      }
    }
    .onChange(of: phase) { _, now in
      if now == .background {
        away = true
        model.away()
      }
      if now == .active, away {
        away = false
        model.resume()
      }
    }
    .sheet(isPresented: $model.help) { MessagesHelp() }
  }

  private func stack<V: View>(_ t: Tab, @ViewBuilder _ root: () -> V) -> some View {
    NavigationStack(path: model.stack(t)) {
      root().navigationDestination(for: Page.self) { p in
        PageView(model: model, page: p, host: p.host, tab: t)
      }
    }
  }
}

struct PageView: View {
  @ObservedObject var model: AppModel
  let page: Page
  @ObservedObject var host: WebHost
  let tab: Tab

  var body: some View {
    VStack(spacing: 0) {
      // The page shows its own title and actions below this.
      // A screen for something left out of the app has one way back, its own.
      if host.problem?.why != .notInApp {
        HStack {
          Button { model.back(page, tab) } label: {
            HStack(spacing: 4) {
              Image(systemName: "chevron.left").fontWeight(.semibold)
              Text("Back")
            }
            .font(.subheadline).foregroundStyle(Color.ink)
            .padding(.horizontal, 14).frame(height: 36).contentShape(Rectangle())
          }
          .accessibilityLabel("Back")
          .accessibilityIdentifier("back")
          Spacer()
        }
      }
      WebSurface(host: host, leave: ("Go back", { model.pop(page, tab) }))
    }
    .background(Color.white)
    .navigationBarBackButtonHidden()
    .toolbar(.hidden, for: .navigationBar)
    .toolbar(.hidden, for: .tabBar)
    .overlay(alignment: .leading) {
      // A swipe from the edge goes back, as the hidden system button would.
      Color.clear.frame(width: 10).contentShape(Rectangle())
        .gesture(
          DragGesture(minimumDistance: 20).onEnded { g in
            if g.translation.width > 60 { model.back(page, tab) }
          })
    }
  }
}
