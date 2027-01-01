import Messages
import SwiftUI
import UIKit

final class MessagesViewController: MSMessagesAppViewController, Conversation {
  private let model = ChatModel()
  private var sessions: [String: MSSession] = [:]

  override func viewDidLoad() {
    super.viewDidLoad()
    model.conversation = self
    model.age.host = { [weak self] in self }
    // Info.plist's UIUserInterfaceStyle doesn't reach an extension.
    overrideUserInterfaceStyle = .light
    let host = UIHostingController(rootView: ChatView(model: model))
    addChild(host)
    host.view.frame = view.bounds
    host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(host.view)
    host.didMove(toParent: self)
    Journal.note("extension started")
  }

  override func willBecomeActive(with conversation: MSConversation) {
    super.willBecomeActive(with: conversation)
    model.expanded = presentationStyle == .expanded
    Journal.note("active with \(conversation.remoteParticipantIdentifiers.count) others")
    if let m = conversation.selectedMessage { open(m) }
    if model.age.open { model.resume() }
  }

  override func didBecomeActive(with conversation: MSConversation) {
    super.didBecomeActive(with: conversation)
    if model.screen != .picker, presentationStyle == .compact { expand() }
    if !model.age.open { Task { await model.age.run() } }
  }

  override func willResignActive(with conversation: MSConversation) {
    super.willResignActive(with: conversation)
    // Closing the web view frees its socket.
    model.rest()
  }

  override func didSelect(_ message: MSMessage, conversation: MSConversation) {
    super.didSelect(message, conversation: conversation)
    open(message)
  }

  override func didReceive(_ message: MSMessage, conversation: MSConversation) {
    super.didReceive(message, conversation: conversation)
    if let id = keep(message) { model.arrived(id) }
  }

  // Messages may hold an accepted bubble in the compose field until the player sends it.
  override func didStartSending(_ message: MSMessage, conversation: MSConversation) {
    super.didStartSending(message, conversation: conversation)
    Journal.note("Messages started sending a bubble")
    if let url = message.url, let id = model.api.site.table(in: url) { model.dispatched(id) }
  }

  override func didCancelSending(_ message: MSMessage, conversation: MSConversation) {
    super.didCancelSending(message, conversation: conversation)
    Journal.note("bubble removed before sending")
    if let url = message.url, let id = model.api.site.table(in: url) { model.withdrawn(id) }
  }

  override func willTransition(to presentationStyle: MSMessagesAppPresentationStyle) {
    super.willTransition(to: presentationStyle)
    model.expanded = presentationStyle == .expanded
  }

  private func keep(_ m: MSMessage) -> String? {
    guard let url = m.url, let id = model.api.site.table(in: url) else { return nil }
    if let s = m.session { sessions[id] = s }
    return id
  }

  private func open(_ m: MSMessage) {
    if let id = keep(m) {
      model.open(id, path: m.url.flatMap { model.api.site.path(of: $0) })
    } else {
      Journal.note("bubble with an unknown link")
    }
  }

  // MARK: Conversation

  var key: String {
    let ids = activeConversation?.remoteParticipantIdentifiers.map(\.uuidString).sorted() ?? []
    return String(ids.joined(separator: ",").prefix(200))
  }

  var people: Int { (activeConversation?.remoteParticipantIdentifiers.count ?? 1) + 1 }

  func expand() {
    if presentationStyle != .expanded { requestPresentationStyle(.expanded) }
  }

  func collapse() {
    if presentationStyle != .compact { requestPresentationStyle(.compact) }
  }

  private func current() throws -> MSConversation {
    guard let c = activeConversation else { throw CocoaError(.userCancelled) }
    return c
  }

  private func message(_ b: Bubble) -> MSMessage {
    let session = sessions[b.table] ?? MSSession()
    sessions[b.table] = session
    let m = MSMessage(session: session)
    let layout = MSMessageTemplateLayout()
    layout.image = b.image.flatMap { UIImage(data: $0) }
    layout.caption = b.caption
    layout.subcaption = b.subcaption
    m.layout = layout
    m.url = model.api.site.url(b.path)
    m.summaryText = b.summary
    m.accessibilityLabel = "\(b.caption). \(b.subcaption)"
    return m
  }

  private func wait(_ run: (@escaping @Sendable (Error?) -> Void) -> Void) async throws {
    try await withCheckedThrowingContinuation { (c: CheckedContinuation<Void, Error>) in
      run { error in
        if let error { c.resume(throwing: error) } else { c.resume() }
      }
    }
  }

  func send(_ bubble: Bubble) async throws {
    let c = try current()
    let m = message(bubble)
    try await wait { c.send(m, completionHandler: $0) }
  }

  func stage(_ bubble: Bubble) async throws {
    let c = try current()
    let m = message(bubble)
    try await wait { c.insert(m, completionHandler: $0) }
  }

  func stage(text: String) async throws {
    let c = try current()
    try await wait { c.insertText(text, completionHandler: $0) }
  }

  func open(_ link: URL) {
    extensionContext?.open(link) { ok in
      if !ok { Journal.note("couldn't open the app") }
    }
  }
}
