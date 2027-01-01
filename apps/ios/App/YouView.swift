import SwiftUI

struct YouView: View {
  @ObservedObject var model: AppModel
  @ObservedObject var push: Push
  @AppStorage(Haptics.key) private var haptics = true
  @Environment(\.room) private var room

  private var player: Actor? { model.actor?.id == nil ? nil : model.actor }

  var body: some View {
    List {
      if room.wide {
        Section { Heading(title: "You", room: room).listRowInsets(EdgeInsets()) }
      }
      Section {
        if let a = player {
          HStack(spacing: 14) {
            Text(String(a.name.prefix(1)).uppercased()).font(.title2.weight(.bold))
              .foregroundStyle(.white).frame(width: 52, height: 52)
              .background(Color.brand, in: Circle()).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
              Text(a.name).font(.title3.weight(.semibold)).accessibilityIdentifier("who")
              Text(a.guest ? "Playing as a guest" : "Signed in").font(.subheadline)
                .foregroundStyle(Color.muted)
            }
          }
          .padding(.vertical, 6)
          if a.guest {
            item("Create an account", "person.crop.circle.badge.plus") { model.visit(model.info.signin) }
          }
          item(a.guest ? "Your games and data" : "Account", "person.text.rectangle") {
            model.visit(model.info.account)
          }
        } else {
          VStack(alignment: .leading, spacing: 10) {
            Text("Keep your games").font(.headline)
            Text("You can play without an account. Sign in to keep your games and results on every device.")
              .font(.subheadline).foregroundStyle(Color.muted)
            Button("Sign in") { model.visit(model.info.signin) }.buttonStyle(Filled(wide: true))
              .accessibilityIdentifier("signin")
          }
          .padding(.vertical, 6)
        }
      }

      Section {
        switch push.state {
        case .on, .off:
          Toggle(isOn: Binding(
            get: { push.state == .on },
            set: { on in Task { _ = on ? await push.enable() : await push.disable() } })
          ) { Label("Turn notifications", systemImage: "bell") }
          .disabled(push.busy).tint(.green)
          .accessibilityIdentifier("push")
        case .blocked:
          item("Allow notifications in Settings", "bell.slash") {
            if let u = URL(string: UIApplication.openNotificationSettingsURLString) {
              UIApplication.shared.open(u)
            }
          }
        case .none: EmptyView()
        }
        // iPads have nothing to buzz with.
        if !Room.pad {
          Toggle(isOn: $haptics) { Label("Haptics", systemImage: "iphone.radiowaves.left.and.right") }
            .tint(.green)
        }
        item("Playing in Messages", "message") { model.help = true }
      }

      Section {
        item("Game index", "list.bullet") { model.visit(model.info.index) }
        item("Help and support", "questionmark.circle") { model.visit(model.info.support) }
        item("Privacy", "hand.raised") { model.visit(model.info.privacy) }
        item("Terms of use", "doc.plaintext") { model.visit(model.info.terms) }
      } footer: {
        if player == nil { version }
      }

      if let a = player {
        Section {
          Button(a.guest ? "Delete guest data" : "Delete account", role: .destructive) {
            model.visit(model.info.delete)
          }
        } footer: {
          version
        }
      }
    }
    .centered(room, on: Color(.systemGroupedBackground))
    .titled("You", room)
    .refreshable { await model.refresh() }
  }

  private var version: some View {
    Text("Zolvery \(Build.label)").frame(maxWidth: .infinity).padding(.top, 12)
  }

  private func item(_ title: String, _ icon: String, _ run: @escaping () -> Void) -> some View {
    Button(action: run) {
      HStack {
        Label(title, systemImage: icon).foregroundStyle(Color.ink)
        Spacer()
        Image(systemName: "chevron.right").font(.footnote.weight(.semibold))
          .foregroundStyle(Color.muted.opacity(0.6)).accessibilityHidden(true)
      }
      .contentShape(Rectangle())
    }
  }
}

struct MessagesHelp: View {
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: 22) {
          Logo(size: 56).frame(maxWidth: .infinity)
          Text("Play inside Messages").font(.title2.weight(.bold)).frame(maxWidth: .infinity)
          step("message", "Open a conversation", "In Messages, open a chat with a friend.")
          step("plus.circle", "Tap + and choose Zolvery", "If you don't see it, swipe up in the list or tap More.")
          step("square.grid.2x2", "Pick a game", "Make a move and send it into the chat.")
          step("arrow.left.arrow.right", "Take turns", "Your friend taps the game to answer. Play whenever you like.")
          Text("Friends who don't have the app can join from a link. Open a game here and invite them.")
            .font(.subheadline).foregroundStyle(Color.muted)
          Button("Open Messages") {
            if let u = URL(string: "sms:") { UIApplication.shared.open(u) }
          }
          .buttonStyle(Filled(wide: true))
        }
        .padding(24)
      }
      .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Done") { dismiss() } } }
    }
    .tint(.ink)
  }

  private func step(_ icon: String, _ title: String, _ text: String) -> some View {
    HStack(alignment: .top, spacing: 14) {
      Image(systemName: icon).font(.title3).frame(width: 32).foregroundStyle(Color.ink)
        .accessibilityHidden(true)
      VStack(alignment: .leading, spacing: 2) {
        Text(title).font(.headline)
        Text(text).font(.subheadline).foregroundStyle(Color.muted)
      }
    }
    .accessibilityElement(children: .combine)
  }
}
