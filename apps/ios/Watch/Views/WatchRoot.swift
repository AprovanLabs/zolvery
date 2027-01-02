import SwiftUI

struct WatchRoot: View {
  @ObservedObject var model: WatchModel
  let icons: WatchIcons
  @Environment(\.scenePhase) private var phase
  @State private var started = false

  var body: some View {
    NavigationStack(path: $model.path) {
      // A tint over the whole stack fills the toolbar's buttons.
      content.tint(.bright).navigationDestination(for: String.self) { slug in
        WatchGame(slug: slug, model: model).id(slug)
      }
    }
    .task {
      guard !started else { return }
      await model.start()
      started = true
      #if DEBUG
        await WatchLaunch.shared.run(model)
      #endif
    }
    .onChange(of: phase) { _, now in
      if now == .active, started { Task { await model.resume() } }
    }
    .onChange(of: model.path) { was, now in
      guard now.isEmpty else { return }
      Task { await model.back(from: was.last) }
    }
  }

  @ViewBuilder private var content: some View {
    switch model.gate {
    case .checking: ProgressView()
    case .waiting:
      WatchNotice(
        title: "Open Zolvery on your iPhone", text: "Then come back here to play.",
        action: "Try again"
      ) { Task { await model.askPhone() } }
    case .tooYoung:
      WatchNotice(
        icon: "person.crop.circle.badge.xmark", title: "Zolvery is for ages 13 and up",
        text: "You can review your age range in Settings on your iPhone.")
    case .open:
      if !model.games.isEmpty {
        WatchList(model: model, icons: icons)
      } else if let t = model.trouble, !model.loading {
        WatchNotice(icon: t.icon, title: t.title, text: t.watchHint, action: "Try again") {
          Task { await model.refresh() }
        }
      } else {
        ProgressView()
      }
    }
  }
}

extension WidgetTrouble {
  var watchHint: String? {
    switch self {
    case .offline: "Check your connection."
    case .unreachable, .busy: "Try again in a moment."
    case .stopped, .empty: nil
    }
  }
}

struct WatchList: View {
  @ObservedObject var model: WatchModel
  let icons: WatchIcons

  var body: some View {
    List {
      ForEach(WatchFit.groups(model.games)) { group in
        Section {
          ForEach(group.games, id: \.slug) { g in
            NavigationLink(value: g.slug) {
              WatchRow(game: g, going: model.going.contains(g.slug), icons: icons)
            }
            .accessibilityIdentifier("watch-game-\(g.slug)")
          }
        } header: {
          if let title = group.title { Text(title) }
        }
      }
    }
    .navigationTitle("Zolvery")
    .onChange(of: model.games, initial: true) { _, now in icons.keep(only: now) }
  }
}

struct WatchRow: View {
  let game: WidgetGame
  let going: Bool
  let icons: WatchIcons

  var body: some View {
    HStack(spacing: 10) {
      WatchIcon(game: game, icons: icons)
      VStack(alignment: .leading, spacing: 1) {
        Text(game.name).font(.system(.body, weight: .semibold)).lineLimit(2)
        if let line = WatchFit.line(game, going: going) {
          Text(line)
            .font(.footnote.weight(game.strong == true ? .semibold : .regular))
            .foregroundStyle(game.strong == true ? Color.bright : Color.secondary)
            .lineLimit(2)
        }
      }
      Spacer(minLength: 0)
    }
    .padding(.vertical, 4)
  }
}
