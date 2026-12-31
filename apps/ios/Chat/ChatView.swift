import SwiftUI

struct ChatView: View {
  @ObservedObject var model: ChatModel

  var body: some View {
    ZStack {
      Color.white.ignoresSafeArea()
      switch model.screen {
      case .picker:
        Chooser(model: model)
      case .gone(let title, let text):
        Notice(icon: "xmark.circle", title: title, text: text, action: "Choose a game") {
          model.back()
        }
      case .lobby, .table:
        if model.expanded, let host = model.host {
          Board(model: model, host: host)
        } else {
          Folded(model: model)
        }
      }
      if let aside = model.aside {
        VStack(spacing: 0) {
          HStack {
            Spacer()
            Button("Done") { model.closeAside() }.buttonStyle(Quiet())
          }
          .padding(8)
          WebSurface(host: aside).id(ObjectIdentifier(aside))
        }
        .background(Color.white)
      }
    }
    .tint(.brand)
    .environment(\.colorScheme, .light)
  }
}

private struct Chooser: View {
  @ObservedObject var model: ChatModel

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 14) {
        if model.offline {
          Notice(
            icon: "wifi.slash", title: "Can't reach Zolvery",
            text: "Check your connection and try again.", action: "Try again"
          ) { Task { await model.refresh() } }
        } else {
          if let p = model.problem {
            Text(p).font(.footnote).foregroundStyle(.red)
          }
          ForEach(model.tables.prefix(model.expanded ? 10 : 2)) { t in
            Button { model.show(t.id) } label: { TableRow(table: t) }
              .buttonStyle(.plain)
              .accessibilityIdentifier("table-\(t.game)")
          }
          Text(model.tables.isEmpty ? "Choose a game" : "New game")
            .font(.headline).foregroundStyle(Color.ink)
          LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 16) {
            ForEach(ChatGame.all) { g in
              Button { model.pick(g) } label: {
                VStack(spacing: 6) {
                  GameIcon(game: g.id, size: 64)
                    .opacity(model.opening == g.id ? 0.4 : 1)
                    .overlay { if model.opening == g.id { ProgressView() } }
                  Text(g.name).font(.footnote.weight(.medium)).foregroundStyle(Color.ink)
                    .lineLimit(1).minimumScaleFactor(0.8)
                }
                .frame(maxWidth: .infinity)
              }
              .buttonStyle(.plain)
              .accessibilityIdentifier("game-\(g.id)")
            }
          }
          if model.expanded, let a = model.actor, a.id == nil || a.guest {
            Button(a.id == nil ? "Sign in to Zolvery" : "Create an account") { model.signIn() }
              .buttonStyle(Quiet()).frame(maxWidth: .infinity).padding(.top, 8)
          }
        }
      }
      .padding(16)
    }
  }
}

/// What shows in the keyboard area while a table is open.
private struct Folded: View {
  @ObservedObject var model: ChatModel

  private var line: String {
    switch model.delivery {
    case .sent: return "Sent. \(model.turns.status)"
    case .staged: return "Ready to send. \(model.turns.status)"
    default: return model.turns.status
    }
  }

  var body: some View {
    VStack(spacing: 12) {
      if let g = model.game {
        GameIcon(game: g.id, size: 56)
        VStack(spacing: 2) {
          Text(g.name).font(.headline).foregroundStyle(Color.ink)
          Text(line).font(.subheadline).foregroundStyle(Color.muted)
            .multilineTextAlignment(.center)
            .accessibilityIdentifier("status")
        }
      }
      HStack(spacing: 10) {
        Button("All games") { model.back() }.buttonStyle(Quiet())
        Button("Open board") { model.conversation?.expand() }.buttonStyle(Filled())
      }
    }
    .padding(16)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }
}

private struct Board: View {
  @ObservedObject var model: ChatModel
  let host: WebHost

  private var line: String {
    switch model.delivery {
    case .sending: return "Sending…"
    case .sent: return "Sent"
    case .staged: return "Ready to send"
    case .needsTap: return "Tap to send"
    case .failed(let why): return why
    case .idle:
      if case .lobby = model.screen { return model.game?.name ?? "" }
      return model.turns.status
    }
  }

  var body: some View {
    VStack(spacing: 0) {
      WebSurface(host: host).id(ObjectIdentifier(host))
      Divider()
      HStack(spacing: 8) {
        Button { model.back() } label: {
          Image(systemName: "square.grid.2x2").font(.body.weight(.medium))
            .foregroundStyle(Color.ink).frame(width: 40, height: 40)
            .background(Color.soft).clipShape(RoundedRectangle(cornerRadius: 10))
        }
        .accessibilityLabel("All games")
        Text(line).font(.subheadline.weight(.medium)).foregroundStyle(Color.ink).lineLimit(2)
          .minimumScaleFactor(0.85).padding(.leading, 4)
          .frame(maxWidth: .infinity, alignment: .leading)
          .accessibilityIdentifier("status")
        if model.turns.canSend {
          Menu {
            Button("Send as a link", systemImage: "link") { model.sendLink() }
          } label: {
            Image(systemName: "ellipsis").foregroundStyle(Color.muted).frame(width: 32, height: 40)
              .contentShape(Rectangle())
          }
          .accessibilityLabel("More")
          Button(model.turns.sendLabel) { model.deliver(auto: false) }
            .buttonStyle(Filled())
            .fixedSize()
            .disabled(model.delivery == .sending)
            .opacity(model.delivery == .sending ? 0.6 : 1)
            .accessibilityIdentifier("send")
        }
      }
      .padding(.horizontal, 12).padding(.vertical, 8)
    }
  }
}
