import SwiftUI

struct TurnsView: View {
  @ObservedObject var model: AppModel
  @ObservedObject var push: Push
  @AppStorage("pushAsked") private var asked = false
  @State private var leaving: TableSummary?
  @Environment(\.room) private var room

  var body: some View {
    Group {
      if model.tables.isEmpty && model.invites.isEmpty {
        if model.offline {
          Notice.offline { Task { await model.reload() } }
        } else if !model.loaded {
          ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
          Notice(
            icon: "hourglass", title: "No games going",
            text: "Invite a friend with a link or start a game in Messages. Your turns show up here.",
            action: "Find a game", other: ("How to play in Messages", { model.help = true })
          ) { model.tab = .games }
        }
      } else {
        list
      }
    }
    .background(Color.white)
    .titled("Your turn", room)
    .confirmationDialog(
      "Leave this game?", isPresented: Binding(get: { leaving != nil }, set: { if !$0 { leaving = nil } }),
      titleVisibility: .visible, presenting: leaving
    ) { t in
      Button("Leave game", role: .destructive) { model.leave(t) }
    }
  }

  private var list: some View {
    let mine = model.tables.filter(\.myTurn)
    let rest = model.tables.filter { !$0.myTurn }
    return List {
      Heading(title: "Your turn", room: room)
      if push.state == .off && !asked {
        VStack(alignment: .leading, spacing: 10) {
          Text("Know when it's your turn").font(.headline)
          Text("Get a notification when a friend makes a move.").font(.subheadline)
            .foregroundStyle(Color.muted)
          HStack {
            Button("Turn on") { Task { _ = await push.enable() } }.buttonStyle(Filled())
              .disabled(push.busy)
            Button("Not now") { asked = true }.buttonStyle(Quiet())
          }
        }
        .padding(.vertical, 8)
        .listRowSeparator(.hidden)
      }
      group("Waiting on you", mine)
      if !model.invites.isEmpty {
        Section("Invitations") {
          ForEach(model.invites) { i in
            Button { model.visit(Site.path(table: i.table)) } label: {
              Row(game: model.catalog?.game(i.game), title: i.title, line: "\(i.from.name) invited you", strong: true)
            }
            .buttonStyle(Pressed())
            .swipeActions {
              Button("Decline", role: .destructive) { model.decline(i) }
            }
          }
        }
      }
      group("Waiting on others", rest)
    }
    .listStyle(.plain)
    .centered(room)
    .refreshable { await model.refresh() }
  }

  @ViewBuilder
  private func group(_ title: String, _ tables: [TableSummary]) -> some View {
    if !tables.isEmpty {
      Section(title) {
        ForEach(tables) { t in
          Button { model.visit(Site.path(table: t.id)) } label: {
            TableRow(table: t, catalog: model.catalog)
          }
          .buttonStyle(Pressed())
          .accessibilityIdentifier("turn-\(t.game)")
          .swipeActions {
            Button("Leave") { leaving = t }.tint(.red)
            Button("Share link") { model.share(table: t) }.tint(.gray)
          }
          .contextMenu {
            Button("Share link", systemImage: "square.and.arrow.up") { model.share(table: t) }
            Button("Leave game", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) {
              leaving = t
            }
          }
        }
      }
    }
  }
}
