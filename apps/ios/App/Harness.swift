#if DEBUG
  import SwiftUI
  import UIKit
  import WebKit

  /// Settings the UI tests pass in. Release builds leave this file out.
  enum Launch {
    static let env = ProcessInfo.processInfo.environment
    static var chat: Bool { env["ZOLVERY_HARNESS"] == "1" }

    static func prepare() {
      let vault = Vault(site: .current)
      if env["ZOLVERY_RESET"] == "1" {
        for k in [Credential.key, "chats", "journal"] { vault.write(k, nil) }
      }
      if let token = env["ZOLVERY_SESSION"] {
        vault.save(Credential(token: token, expires: Date().addingTimeInterval(86400)), Credential.key)
      }
    }
  }

  /// A stand-in for Messages that hosts the same chat screens.
  @MainActor
  final class Harness: ObservableObject, Conversation {
    let key = "harness"
    // Its own storage, as the extension has, so sessions cross through the keychain.
    let model = ChatModel(store: .nonPersistent())
    @Published var bubbles: [Bubble] = []
    @Published var staged: String?
    @Published var opened: String?
    private var refuse = Launch.env["ZOLVERY_REFUSE"] == "1"

    init() {
      model.conversation = self
    }

    func start() async {
      await model.refresh()
      if let id = Launch.env["ZOLVERY_TABLE"] { model.show(id) }
    }

    func expand() { model.expanded = true }
    func collapse() { model.expanded = false }

    func send(_ bubble: Bubble) async throws {
      if refuse {
        refuse = false
        throw NSError(domain: "harness", code: 1)
      }
      bubbles.removeAll { $0.table == bubble.table }
      bubbles.append(bubble)
    }

    func stage(_ bubble: Bubble) async throws { staged = bubble.path }
    func stage(text: String) async throws { staged = text }
    func openApp(_ path: String) {
      opened = path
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
                Button { model.show(b.table) } label: { BubbleView(bubble: b) }
                  .buttonStyle(.plain).accessibilityIdentifier("bubble")
              }
              if let o = harness.opened {
                Text(o).font(.caption).accessibilityIdentifier("opened")
              }
            }
            .padding(14)
          }
          Text(harness.staged ?? "iMessage").font(.subheadline).foregroundStyle(Color.muted)
            .lineLimit(1).padding(.horizontal, 14).padding(.vertical, 8)
            .frame(maxWidth: .infinity, alignment: .leading)
            .overlay(Capsule().stroke(Color.gray.opacity(0.4)))
            .padding(.horizontal, 12).padding(.bottom, 8)
            .accessibilityIdentifier("compose")
        }
        ChatView(model: model)
          .frame(height: model.expanded ? nil : 330)
          .clipShape(UnevenRoundedRectangle(topLeadingRadius: 18, topTrailingRadius: 18))
          .background(
            UnevenRoundedRectangle(topLeadingRadius: 18, topTrailingRadius: 18)
              .fill(Color.white).shadow(color: .black.opacity(0.15), radius: 10)
              .ignoresSafeArea(edges: .bottom))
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
