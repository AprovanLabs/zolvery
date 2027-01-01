import SwiftUI
import UIKit
import WebKit

/// Keeps the app upright, except while a game that also plays sideways is open.
@MainActor
final class Turning: NSObject, UIApplicationDelegate {
  private static var mask: UIInterfaceOrientationMask = .portrait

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
    Turning.mask
  }
}

@main
struct ZolveryApp: App {
  @UIApplicationDelegateAdaptor(Turning.self) private var turning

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
          HomeView()
        }
      #else
        HomeView()
      #endif
    }
  }
}

@MainActor
final class HomeModel: ObservableObject {
  let api = API()
  @Published var actor: Actor?
  @Published var tables: [TableSummary] = []
  @Published var offline = false
  @Published var page: WebHost?

  func refresh() async {
    do {
      actor = try await api.actor()
      tables = try await api.tables().sorted { $0.myTurn && !$1.myTurn }
      offline = false
    } catch let e as APIError {
      offline = e.offline
    } catch {}
  }

  func open(_ path: String) {
    if let page {
      page.load(path)
      return
    }
    let h = WebHost(site: api.site, chat: false)
    h.onOutside = { UIApplication.shared.open($0) }
    h.onTurns = { Turning.allow($0) }
    page = h
    h.load(path)
  }

  func close() {
    guard let h = page else { return }
    page = nil
    h.onTurns = nil
    Turning.allow(false)
    Task {
      await h.session.sync()
      h.close()
      await refresh()
    }
  }

  func resume() {
    page?.resume()
    Task { await refresh() }
  }
}

struct HomeView: View {
  @StateObject private var model = HomeModel()
  @Environment(\.scenePhase) private var phase
  @Environment(\.verticalSizeClass) private var height
  @State private var notes = false

  var body: some View {
    NavigationStack {
      Group {
        if let page = model.page {
          WebSurface(host: page)
            .ignoresSafeArea(edges: .bottom)
            .toolbar {
              ToolbarItem(placement: .topBarLeading) {
                Button { model.close() } label: { Label("Home", systemImage: "chevron.left") }
                  .labelStyle(.titleAndIcon)
              }
            }
            .navigationBarTitleDisplayMode(.inline)
            // Sideways, the game has the whole height and its own way back.
            .toolbar(height == .compact ? .hidden : .automatic, for: .navigationBar)
        } else {
          home.navigationTitle("Zolvery")
        }
      }
      .background(Color.white)
    }
    .tint(.brand)
    .preferredColorScheme(.light)
    .task { await model.refresh() }
    .onChange(of: phase) { _, now in if now == .active { model.resume() } }
    .onOpenURL { url in if let p = Site.path(fromAppLink: url) { model.open(p) } }
    .sheet(isPresented: $notes) { NotesView() }
  }

  private var home: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 20) {
        if model.offline {
          Notice(
            icon: "wifi.slash", title: "Can't reach Zolvery",
            text: "Check your connection and try again.", action: "Try again"
          ) { model.resume() }
        }
        VStack(alignment: .leading, spacing: 6) {
          Label("Play in Messages", systemImage: "message.fill")
            .font(.headline).foregroundStyle(Color.brand)
          Text("Open a conversation, tap the + button, and choose Zolvery. You may find it under More.")
            .font(.subheadline).foregroundStyle(Color.ink)
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.brand.opacity(0.08)).clipShape(RoundedRectangle(cornerRadius: 14))

        if !model.tables.isEmpty {
          VStack(alignment: .leading, spacing: 8) {
            Text("Your games").font(.headline)
            ForEach(model.tables) { t in
              Button { model.open(Site.path(table: t.id)) } label: { TableRow(table: t) }
                .buttonStyle(.plain)
            }
          }
        }

        VStack(alignment: .leading, spacing: 10) {
          Button { model.open("/") } label: { Text("Browse all games").frame(maxWidth: .infinity) }
            .buttonStyle(Filled())
          if let a = model.actor, a.id != nil {
            Text("Playing as \(a.name)").font(.subheadline).foregroundStyle(Color.muted)
              .accessibilityIdentifier("who")
            HStack {
              if a.guest {
                Button("Create an account") { model.open(Site.signIn(next: "/")) }
                  .buttonStyle(Quiet())
              }
              Button("Account") { model.open("/account") }.buttonStyle(Quiet())
            }
          } else if model.actor != nil {
            Button { model.open(Site.signIn(next: "/")) } label: {
              Text("Sign in").frame(maxWidth: .infinity)
            }
            .buttonStyle(Quiet())
          }
        }

        Button("Test notes") { notes = true }.font(.footnote).foregroundStyle(Color.muted)
          .frame(maxWidth: .infinity).padding(.top, 12)
      }
      .padding(16)
    }
    .refreshable { await model.refresh() }
  }
}

/// What the prototype recorded, for testers to pass on.
struct NotesView: View {
  @State private var lines = Journal.lines()
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    NavigationStack {
      ScrollView {
        Text(lines.isEmpty ? "Nothing recorded yet." : lines.reversed().joined(separator: "\n"))
          .font(.caption.monospaced()).textSelection(.enabled)
          .frame(maxWidth: .infinity, alignment: .leading).padding()
      }
      .navigationTitle("Test notes").navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) { Button("Done") { dismiss() } }
        ToolbarItemGroup(placement: .topBarTrailing) {
          Button("Clear") {
            Journal.clear()
            lines = []
          }
          ShareLink(item: lines.joined(separator: "\n"))
        }
      }
    }
  }
}
