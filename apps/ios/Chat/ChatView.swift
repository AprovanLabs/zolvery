import SwiftUI

struct ChatView: View {
  @ObservedObject var model: ChatModel
  @ObservedObject var age: AgeGate

  init(model: ChatModel) {
    self.model = model
    age = model.age
  }

  var body: some View {
    ZStack {
      Color.white.ignoresSafeArea()
      if !age.open {
        AgeView(gate: age) { model.conversation?.open(Site.appLink("/")) }
      } else if model.screen == .picker {
        Chooser(model: model)
      } else if let host = model.host {
        // The web view stays in place while folded, so the table keeps up.
        WebSurface(host: host, leave: ("Choose a game", { model.back() }))
          .id(ObjectIdentifier(host))
          .opacity(model.expanded ? 1 : 0)
          .allowsHitTesting(model.expanded)
          .accessibilityHidden(!model.expanded)
        if !model.expanded { Folded(model: model, host: host) }
      }
    }
    .tint(.ink)
    .environment(\.colorScheme, .light)
  }
}

private struct Chooser: View {
  @ObservedObject var model: ChatModel

  var body: some View {
    if model.catalog == nil {
      if model.offline {
        Notice.offline { Task { await model.refresh() } }
      } else {
        ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
      }
    } else {
      ScrollView {
        VStack(alignment: .leading, spacing: 12) {
          if model.offline {
            Label("You're offline", systemImage: "wifi.slash").font(.footnote)
              .foregroundStyle(Color.muted)
          }
          if let p = model.problem {
            Text(p).font(.footnote).foregroundStyle(.red)
          }
          if !model.tables.isEmpty {
            VStack(spacing: 0) {
              ForEach(model.tables.prefix(model.expanded ? 10 : 2)) { t in
                Button { model.open(t.id) } label: { TableRow(table: t, catalog: model.catalog) }
                  .buttonStyle(Pressed())
                  .accessibilityIdentifier("table-\(t.game)")
              }
            }
            Divider()
          }
          Text(model.tables.isEmpty ? "Choose a game" : "New game")
            .font(.headline).foregroundStyle(Color.ink)
          LazyVGrid(
            columns: Array(repeating: GridItem(.flexible(), spacing: 8, alignment: .top), count: 4),
            spacing: 16
          ) {
            ForEach(model.games) { g in
              Button { model.pick(g) } label: {
                VStack(spacing: 6) {
                  GameIcon(game: g, size: 64)
                    .opacity(model.opening == g.id ? 0.4 : 1)
                    .overlay { if model.opening == g.id { ProgressView() } }
                  Text(g.name).font(.caption.weight(.medium)).foregroundStyle(Color.ink)
                    .lineLimit(2).multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity)
              }
              .buttonStyle(Pressed())
              .accessibilityIdentifier("game-\(g.id)")
            }
          }
        }
        .padding(16)
      }
      .refreshable { await model.refresh() }
    }
  }
}

/// What shows in the keyboard area while a table is open.
private struct Folded: View {
  @ObservedObject var model: ChatModel
  @ObservedObject var host: WebHost

  private var line: String {
    if host.failed { return "Can't reach Zolvery" }
    if host.problem != nil { return "This table isn't available" }
    guard let t = model.table else { return "" }
    switch model.delivery {
    case .staged: return "Tap send to share it"
    case .needsTap: return "Open the board to send your move"
    default: return t.line
    }
  }

  var body: some View {
    VStack(spacing: 12) {
      GameIcon(game: model.game, size: 56)
      VStack(spacing: 2) {
        Text(model.table?.title ?? model.game?.name ?? "Zolvery").font(.headline)
          .foregroundStyle(Color.ink)
        Text(line).font(.subheadline.weight(model.table?.myTurn == true ? .semibold : .regular))
          .foregroundStyle(model.table?.myTurn == true ? Color.brand : Color.muted)
          .multilineTextAlignment(.center)
          .accessibilityIdentifier("status")
      }
      HStack(spacing: 10) {
        Button("All games") { model.back() }.buttonStyle(Quiet())
        Button("Open board") { model.conversation?.expand() }.buttonStyle(Filled())
      }
      if let t = model.table, t.seated {
        Button("Send as a link") { model.sendLink() }.font(.footnote.weight(.medium))
          .foregroundStyle(Color.muted).padding(.top, 2)
      }
    }
    .padding(16)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(Color.white)
  }
}
