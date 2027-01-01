import SwiftUI

/// Holds the widget and shows the same board inside the app.
@main
struct DemoApp: App {
  var body: some Scene {
    WindowGroup { Demo() }
  }
}

struct Demo: View {
  @State private var games: [Listing] = []
  @State private var slug: String?
  @State private var kept: Shelf.Kept?
  @State private var shown: Picture?
  @State private var trouble: String?
  @State private var busy = false

  var body: some View {
    VStack(spacing: 20) {
      Text("Hold the Home Screen, tap Edit, then Add Widget, and choose Zolvery Widgets.")
        .font(.subheadline)
        .foregroundStyle(Look.muted)
        .multilineTextAlignment(.center)
      Group {
        if let shown {
          BoardView(picture: shown) { target, label in
            Button { Task { await act(target) } } label: { label }.buttonStyle(.plain)
          }
        } else if let trouble {
          VStack(spacing: 12) {
            Text(trouble).font(.headline)
            Button("Try again") { Task { await load() } }
          }
        } else {
          ProgressView()
        }
      }
      .padding(12)
      .frame(width: 338, height: 354)
      .background(.white, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
      .overlay {
        RoundedRectangle(cornerRadius: 24, style: .continuous).strokeBorder(Look.ink, lineWidth: 2)
      }
      ScrollView(.horizontal, showsIndicators: false) {
        HStack {
          ForEach(games, id: \.slug) { g in
            Button(g.name) { Task { await open(g.slug) } }
              .buttonStyle(.bordered)
              .tint(g.slug == slug ? Look.ink : Look.muted)
          }
        }
        .padding(.horizontal)
      }
    }
    .padding(.vertical)
    .task { await load() }
    .onOpenURL { url in
      let wanted = url.lastPathComponent
      if url.host == "game", !wanted.isEmpty, wanted != "/" { Task { await open(wanted) } }
    }
  }

  private func load() async {
    trouble = nil
    do {
      games = try await BoardAPI().games()
      if let first = slug ?? games.first?.slug { await open(first) }
    } catch {
      trouble = explain(error)
    }
  }

  private func open(_ next: String) async {
    slug = next
    do {
      let k = try await Table.shared.show(next)
      guard slug == next else { return }
      kept = k
      shown = k.state.picture
    } catch {
      shown = nil
      trouble = explain(error)
    }
  }

  private func act(_ target: Target) async {
    guard let k = kept, !busy else { return }
    var cell: Int?
    if case .cell(let i) = target {
      if i < 0 { return }
      cell = i
    }
    busy = true
    defer { busy = false }
    let game = k.state.game.slug
    await Table.shared.act(game, turn: k.turn, cell: cell)
    guard let now = try? await Table.shared.show(game), slug == game else { return }
    kept = now
    if let before = now.state.before {
      shown = before
      try? await Task.sleep(for: .milliseconds(min(now.state.wait ?? 0, 1500)))
    }
    if slug == game { shown = now.state.picture }
  }
}
