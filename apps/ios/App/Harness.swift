#if DEBUG
  import SwiftUI
  import UIKit
  import WebKit
  import WidgetKit

  /// Settings the UI tests pass in. Release builds leave this file out.
  enum Launch {
    static let env = ProcessInfo.processInfo.environment
    static var chat: Bool { env["ZOLVERY_HARNESS"] == "1" }

    static func prepare() {
      let vault = Vault(site: .current)
      if env["ZOLVERY_RESET"] == "1" {
        for k in [Credential.key, "chats", Age.fallback, Age.given, Install.key, WidgetKey.name, WidgetKeys.tried] { vault.write(k, nil) }
        if let id = Bundle.main.bundleIdentifier { UserDefaults.standard.removePersistentDomain(forName: id) }
      }
      if let given = env["ZOLVERY_WIDGET_AGE"] {
        vault.forWidget.write(Age.given, given == "none" ? nil : Data(given.utf8))
        WidgetCenter.shared.reloadAllTimelines()
      }
      vault.write("known", env["ZOLVERY_KNOWN"] == "1" ? Data([1]) : nil)
      if let token = env["ZOLVERY_SESSION"] {
        vault.save(Credential(token: token, expires: Date().addingTimeInterval(86400)), Credential.key)
      }
    }
  }

  /// A stand-in for Messages that hosts the same chat screens.
  @MainActor
  final class Harness: ObservableObject, Conversation {
    let key = "harness"
    let people = Int(Launch.env["ZOLVERY_PEOPLE"] ?? "") ?? 2
    // Its own storage, as the extension has, so sessions cross through the keychain.
    let model = ChatModel(store: .nonPersistent())
    @Published var bubbles: [Bubble] = []
    @Published var staged: String?
    @Published var opened: String?
    private var stagedBubble: Bubble?
    private var refusals = Int(Launch.env["ZOLVERY_REFUSE"] ?? "") ?? 0

    init() {
      model.conversation = self
    }

    func start() async {
      if let id = Launch.env["ZOLVERY_TABLE"] { model.open(id) }
      await model.start()
    }

    let guest = Launch.env["ZOLVERY_GUEST"]

    /// Fills in and submits the page's name form. On a cold CI simulator a tap in the
    /// web view can leave the field without keyboard focus, so tests don't type there.
    func enterGuest() {
      guard let guest, let view = model.host?.view else { return }
      let script = """
        const field = document.querySelector('form input');
        if (!field) return false;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, name);
        field.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 100));
        field.form.requestSubmit();
        return true;
        """
      view.callAsyncJavaScript(script, arguments: ["name": guest], in: nil, in: .page)
    }

    func expand() { model.expanded = true }
    func collapse() { model.expanded = false }

    func send(_ bubble: Bubble) async throws {
      if refusals > 0 {
        refusals -= 1
        throw NSError(domain: "harness", code: 1)
      }
      post(bubble)
    }

    private func post(_ bubble: Bubble) {
      bubbles.removeAll { $0.table == bubble.table }
      bubbles.append(bubble)
    }

    func stage(_ bubble: Bubble) async throws {
      stagedBubble = bubble
      staged = bubble.caption
    }
    func stage(text: String) async throws {
      stagedBubble = nil
      staged = text
    }

    func dispatch() {
      if let b = stagedBubble {
        post(b)
        model.dispatched(b.table)
      }
      stagedBubble = nil
      staged = nil
    }

    func withdraw() {
      if let b = stagedBubble { model.withdrawn(b.table) }
      stagedBubble = nil
      staged = nil
    }

    func open(_ link: URL) {
      opened = Site.path(fromAppLink: link) ?? link.absoluteString
      collapse()
    }
  }

  struct HarnessView: View {
    @StateObject private var harness = Harness()
    var body: some View {
      HarnessBody(harness: harness, model: harness.model).task { await harness.start() }
    }
  }

  private struct HarnessBody: View {
    @ObservedObject var harness: Harness
    @ObservedObject var model: ChatModel

    var body: some View {
      VStack(spacing: 0) {
        if !model.expanded {
          VStack(spacing: 4) {
            Circle().fill(Color.gray.opacity(0.5)).frame(width: 44, height: 44)
              .overlay(Text("S").font(.headline).foregroundStyle(.white))
            Text("Sam").font(.caption).foregroundStyle(Color.ink)
          }
          .padding(.vertical, 8)
          Divider()
          ScrollView {
            VStack(alignment: .trailing, spacing: 12) {
              Text("Up for a game?")
                .padding(.horizontal, 14).padding(.vertical, 9)
                .background(Color(white: 0.91)).clipShape(Capsule())
                .frame(maxWidth: .infinity, alignment: .leading)
              ForEach(harness.bubbles, id: \.table) { b in
                Button { model.open(b.table, path: b.path) } label: { BubbleView(bubble: b) }
                  .buttonStyle(.plain).accessibilityIdentifier("bubble")
              }
              if let o = harness.opened {
                Text(o).font(.caption).accessibilityIdentifier("opened")
              }
            }
            .padding(14)
          }
          HStack {
            if harness.staged != nil {
              Button { harness.withdraw() } label: { Image(systemName: "xmark.circle.fill") }
                .foregroundStyle(Color.muted).accessibilityIdentifier("withdraw")
            }
            Text(harness.staged ?? "iMessage").font(.subheadline)
              .foregroundStyle(harness.staged == nil ? Color.muted : Color.ink)
              .lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
              .accessibilityIdentifier("compose")
            if harness.staged != nil {
              Button { harness.dispatch() } label: { Image(systemName: "arrow.up.circle.fill") }
                .foregroundStyle(Color.blue).accessibilityIdentifier("dispatch")
            }
          }
          .padding(.horizontal, 14).padding(.vertical, 8)
          .overlay(Capsule().stroke(Color.gray.opacity(0.4)).allowsHitTesting(false))
          .padding(.horizontal, 12).padding(.bottom, 8)
        }
        ChatView(model: model)
          .frame(height: model.expanded ? nil : 330)
          .clipShape(UnevenRoundedRectangle(topLeadingRadius: 18, topTrailingRadius: 18))
          .background(
            UnevenRoundedRectangle(topLeadingRadius: 18, topTrailingRadius: 18)
              .fill(Color.white).shadow(color: .black.opacity(0.15), radius: 10)
              .ignoresSafeArea(edges: .bottom))
      }
      .overlay(alignment: .bottomLeading) {
        if harness.guest != nil && model.expanded {
          Button("Enter name") { harness.enterGuest() }.font(.caption2).padding(4)
            .accessibilityIdentifier("enter-name")
        }
      }
      .background(Color.white)
      .preferredColorScheme(.light)
    }
  }

  private struct BubbleView: View {
    let bubble: Bubble
    var body: some View {
      VStack(alignment: .leading, spacing: 0) {
        if let d = bubble.image, let i = UIImage(data: d) {
          Image(uiImage: i).resizable().scaledToFit().frame(width: 260)
        }
        VStack(alignment: .leading, spacing: 2) {
          Text(bubble.caption).font(.subheadline.weight(.semibold))
          Text(bubble.subcaption).font(.footnote).foregroundStyle(Color.muted)
        }
        .padding(10)
      }
      .frame(width: 260, alignment: .leading)
      .background(Color(white: 0.93))
      .clipShape(RoundedRectangle(cornerRadius: 18))
      .accessibilityElement(children: .combine)
      .accessibilityLabel("\(bubble.caption), \(bubble.subcaption)")
    }
  }
#endif
