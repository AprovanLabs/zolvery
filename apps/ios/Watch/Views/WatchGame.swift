import SwiftUI

/// One game, filling the screen.
struct WatchGame: View {
  let model: WatchModel
  @StateObject private var play: WatchPlay
  @Environment(\.scenePhase) private var phase
  @Environment(\.isLuminanceReduced) private var dimmed
  @State private var asking = false
  @State private var room: [Int]? = WatchGame.settled
  @State private var seen = CGSize.zero
  /// The room found for the last game, since every game gets the same.
  @MainActor private static var settled: [Int]?

  static let bar: CGFloat = 28
  static let gap: CGFloat = 6
  static let edge: CGFloat = 4
  static let foot: CGFloat = 12

  init(slug: String, model: WatchModel) {
    self.model = model
    _play = StateObject(wrappedValue: model.play(slug))
  }

  var body: some View {
    GeometryReader { space in
      content(space.size)
        .frame(width: space.size.width, height: space.size.height)
        .onChange(of: space.size, initial: true) { _, now in seen = now }
    }
    .padding(.horizontal, Self.edge)
    .padding(.bottom, Self.foot)
    .ignoresSafeArea(.container, edges: .bottom)
    .inlineTitle()
    .toolbar {
      if let b = play.button {
        ToolbarItem(placement: .corner) {
          Button {
            if play.asksFirst { asking = true } else { send(.tap(b.tap)) }
          } label: {
            Image(systemName: b.symbol)
          }
          .disabled(play.busy)
          .accessibilityLabel(b.label)
          .accessibilityIdentifier("watch-action")
          // The toolbar keeps a button's first label.
          .id(b.label)
        }
      }
    }
    .confirmationDialog("Start a new game?", isPresented: $asking, titleVisibility: .visible) {
      Button("Start over", role: .destructive) { send(.tap(.again)) }
      Button("Keep playing", role: .cancel) {}
    }
    .sheet(
      isPresented: Binding(get: { play.elsewhere != nil }, set: { if !$0 { play.elsewhere = nil } })
    ) {
      WatchHandoff(page: play.elsewhere ?? "/", model: model)
    }
    .background {
      // Nothing to see: this takes the double tap.
      if let m = play.quick, !asking, play.elsewhere == nil {
        Button("Play") { send(m) }
          .doubleTap(true)
          .frame(width: 1, height: 1)
          .opacity(0.01)
          .allowsHitTesting(false)
          .accessibilityHidden(true)
      }
    }
    .task(id: seen) { await measure(seen) }
    .task(id: Watch(room: room, awake: phase == .active && !dimmed)) {
      guard let room, phase == .active, !dimmed else { return }
      play.feel = {
        $0.play()
        #if DEBUG
          WatchLaunch.shared.felt($0)
        #endif
      }
      play.answered = { [weak model] in model?.noticed() }
      await play.load(room: room)
      #if DEBUG
        WatchLaunch.shared.play = play
      #endif
      await play.follow()
    }
    .onReceive(model.stirred) { id in
      guard id == play.slug, room != nil else { return }
      Task { await play.look() }
    }
    .task(id: play.aim) {
      #if DEBUG
        if WatchLaunch.scripted { return }
      #endif
      // An aim left alone lets go, so the next touch lands where it falls.
      try? await Task.sleep(nanoseconds: 8_000_000_000)
      if !Task.isCancelled { play.rest() }
    }
  }

  private struct Watch: Equatable {
    var room: [Int]?
    var awake: Bool
  }

  /// Takes the room once the layout settles. The first size comes before the navigation
  /// bar takes its share, so a much shorter one later replaces it.
  private func measure(_ size: CGSize) async {
    guard size.width >= 80, size.height >= 80 else { return }
    let now = [Int(size.width), Int(size.height)]
    if let room, now[1] > room[1] - 16 { return }
    try? await Task.sleep(nanoseconds: 250_000_000)
    guard !Task.isCancelled else { return }
    Self.settled = now
    room = now
  }

  private func send(_ move: WatchMove) { Task { await play.play(move) } }

  @ViewBuilder private func content(_ size: CGSize) -> some View {
    switch play.phase {
    case .loading:
      ProgressView()
    case .failed(let t):
      if t == .empty {
        WatchNotice(icon: t.icon, title: "This game isn't available", action: "Back to games") {
          model.path = []
        }
      } else {
        WatchNotice(icon: t.icon, title: t.title, text: t.watchHint, action: "Try again") {
          Task { await play.load() }
        }
      }
    case .playing:
      if let state = play.state, let picture = play.picture, let targets = play.targets,
        let standing = play.standing
      {
        if let card = state.card {
          WatchNotice(
            icon: card.symbol, title: card.title, text: play.cardWords, action: "Continue on iPhone"
          ) { play.elsewhere = play.page }
        } else {
          table(state, picture, targets, standing, size)
        }
      }
    }
  }

  private func table(
    _ state: WidgetState, _ picture: WidgetPicture, _ targets: WatchTargets, _ standing: Standing,
    _ size: CGSize
  ) -> some View {
    let handoff = play.handoff
    let below: CGFloat = handoff ? 40 : play.barred ? Self.bar : 0
    let high = max(1, size.height - (below > 0 ? below + Self.gap : 0))
    let wide = max(1, min(size.width, high * targets.aspect))
    return VStack(spacing: Self.gap) {
      WatchBoard(
        picture: picture, targets: targets, wide: wide,
        aimed: play.aim.target(in: targets), sending: play.sending,
        idle: play.busy, handoff: handoff, stopped: play.stopped,
        hidden: dimmed && picture.stage?.private == true,
        spoken: standing.spoken,
        touch: { p in Task { await play.touch(p, width: wide) } }, send: send
      )
      .frame(width: wide, height: wide / targets.aspect)
      .overlay(alignment: .bottom) {
        if !play.barred, let t = play.trouble {
          Label(t.final ? "Tap to start over" : t.brief, systemImage: t.icon)
            .font(.system(size: 13, weight: .semibold))
            .lineLimit(1)
            .minimumScaleFactor(0.75)
            .foregroundStyle(.white)
            .padding(.horizontal, 10)
            .frame(height: 26)
            .background(Capsule().fill(Color.ink))
            .padding(6)
            .allowsHitTesting(false)
            .accessibilityLabel(t.title)
        }
      }
      .crown { play.turn($0) }
      if handoff {
        Button { play.elsewhere = play.page } label: {
          Text("Continue on iPhone").font(.system(size: 15, weight: .semibold))
            .lineLimit(1).minimumScaleFactor(0.8).frame(maxWidth: .infinity)
        }
        .buttonStyle(.borderedProminent)
        .tint(.brand)
        .frame(width: max(wide, min(size.width - 16, 170)), height: below)
      } else if play.barred {
        WatchBar(standing: standing, pieces: state.pieces, faces: WidgetGame.isEntry(play.slug))
          .frame(width: min(size.width - 20, max(wide, 150)), height: below)
      }
    }
    .environment(\.layoutDirection, .leftToRight)
  }
}

/// The picture, the marks over it, and the touch that plays.
struct WatchBoard: View {
  let picture: WidgetPicture
  let targets: WatchTargets
  let wide: CGFloat
  let aimed: WatchTargets.Target?
  let sending: WidgetTap?
  let idle: Bool
  let handoff: Bool
  let stopped: Bool
  let hidden: Bool
  let spoken: String
  let touch: (CGPoint) -> Void
  let send: (WatchMove) -> Void
  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 12, style: .continuous)
    let inset: CGFloat = targets.grid ? 5 : 0
    let inner = max(1, wide - 2 * inset)
    let art = hidden ? nil : WatchArt.shown(picture.image)
    ZStack {
      Color.white
      if hidden {
        Image(systemName: "eye.slash").font(.title3).foregroundStyle(Color.muted)
      } else {
        ZStack(alignment: .topLeading) {
          if let art {
            Image(art: art).resizable().interpolation(.high)
              .frame(width: inner, height: inner / targets.aspect)
          }
          pressed(inner)
        }
        .frame(width: inner, height: inner / targets.aspect, alignment: .topLeading)
        .contentShape(Rectangle())
        .onTapGesture(coordinateSpace: .local) { p in
          // Touches are measured on the whole width.
          touch(CGPoint(x: p.x * wide / inner, y: p.y * wide / inner))
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(spoken)
        .accessibilityChildren { spokenTargets(inner) }
        .accessibilityIdentifier("watch-board")
      }
    }
    .clipShape(shape)
    .overlay {
      // Outside the clip, so the highlight's shadow fades out past the edge.
      if !hidden {
        let room = CGSize(width: inner, height: inner / targets.aspect)
        ZStack(alignment: .topLeading) {
          if let aimed {
            WatchMark(
              frame: targets.frame(aimed, width: inner), round: aimed.round, room: room,
              dark: dark(around: aimed, art))
          }
        }
        .frame(width: room.width, height: room.height, alignment: .topLeading)
        .animation(still ? nil : .snappy(duration: 0.12), value: aimed?.id)
        #if DEBUG
          .overlay(alignment: .topLeading) { WatchTouch(targets: targets, wide: inner) }
        #endif
        .allowsHitTesting(false)
        .accessibilityHidden(true)
      }
    }
  }

  private func dark(around t: WatchTargets.Target, _ art: CGImage?) -> Bool {
    art.flatMap(WatchArt.tone)?.dark(around: t.frame, in: targets.size) ?? false
  }

  /// The target whose move is on its way.
  @ViewBuilder private func pressed(_ inner: CGFloat) -> some View {
    if let sending, let t = targets.targets.first(where: { $0.move == .tap(sending) }) {
      let f = targets.frame(t, width: inner)
      let o = WatchOutline(f, round: t.round)
      let ink = dark(around: t, WatchArt.shown(picture.image)) ? Color.white : Color.ink
      ZStack {
        o.fill(ink.opacity(0.2))
        o.grown(-1).stroke(ink.opacity(0.6), lineWidth: 2)
      }
      .frame(width: f.width, height: f.height)
      .offset(x: f.minX, y: f.minY)
    }
  }

  /// One element for each target, for VoiceOver.
  private func spokenTargets(_ inner: CGFloat) -> some View {
    ZStack(alignment: .topLeading) {
      if handoff {
        Button("Continue on iPhone") { touch(.zero) }
      } else if stopped {
        // As a touch anywhere does, and as the widget offers.
        if !idle { Button("Start over") { send(.tap(.again)) } }
      } else if !idle {
        ForEach(targets.targets) { t in
          let f = targets.frame(t, width: inner)
          Group {
            if let m = t.move {
              Button(t.label.isEmpty ? "Play" : t.label) { send(m) }
                .accessibilityAddTraits(aimed?.id == t.id ? .isSelected : [])
                .accessibilityIdentifier(t.name)
            } else {
              Text(t.label)
            }
          }
          .frame(width: f.width, height: f.height)
          .offset(x: f.minX, y: f.minY)
        }
        if targets.idle != .tap(.nothing) {
          Button("Put down") { send(targets.idle) }
        }
      }
    }
    .frame(width: inner, height: inner / targets.aspect, alignment: .topLeading)
  }
}

/// Both sides face each other under the board, as in the widget.
struct WatchBar: View {
  let standing: Standing
  let pieces: [Data]?
  /// Whether the pieces are players' faces, which fill their place.
  var faces = false

  var body: some View {
    HStack(spacing: 4) {
      side(standing.mine, leading: true)
      middle.frame(maxWidth: .infinity)
      if let theirs = standing.theirs { side(theirs, leading: false) }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(standing.spoken)
    .accessibilityIdentifier("watch-standing")
  }

  private func side(_ s: Standing.Side, leading: Bool) -> some View {
    HStack(spacing: 4) {
      if leading { mark(s) }
      if let score = s.score {
        Text(score)
          .font(.system(size: 15, weight: .semibold, design: .rounded).monospacedDigit())
          .foregroundStyle(s.look == .waiting ? Color.secondary : Color.white)
          .lineLimit(1)
          .contentTransition(.numericText())
      }
      if !leading { mark(s) }
    }
    .fixedSize()
  }

  /// Pieces are drawn for a white ground, so each sits on a white disc.
  private func mark(_ s: Standing.Side) -> some View {
    let strong = s.look == .active || s.look == .winner
    return ZStack {
      Circle().strokeBorder(strong ? Color.white : Color.white.opacity(0.2), lineWidth: 2)
      Group {
        if faces, let pieces, s.index < pieces.count, let art = WatchArt.shown(pieces[s.index], most: 64) {
          Image(art: art).resizable().interpolation(.high).aspectRatio(contentMode: .fill)
            .clipShape(Circle()).padding(3.5)
        } else {
          Circle().fill(.white).padding(4).overlay { piece(s.index).padding(7) }
        }
      }
      .opacity(s.look == .waiting ? 0.45 : 1)
    }
    .frame(width: 28, height: 28)
    .overlay(alignment: s.index == 0 ? .topLeading : .topTrailing) {
      if s.look == .winner {
        Image(systemName: "crown.fill").font(.system(size: 7, weight: .bold))
          .foregroundStyle(Color.ink)
          .frame(width: 14, height: 14)
          .background(Circle().fill(Color.gold))
          .overlay { Circle().strokeBorder(.black, lineWidth: 1.5) }
          .offset(x: s.index == 0 ? -4 : 4, y: -3)
      }
    }
  }

  @ViewBuilder private func piece(_ i: Int) -> some View {
    if let pieces, i < pieces.count, let art = WatchArt.shown(pieces[i], most: 64) {
      Image(art: art).resizable().interpolation(.high).aspectRatio(contentMode: .fit)
    } else {
      Circle().fill(i == 0 ? Color.bright : Color(red: 1, green: 0.6, blue: 0.38))
        .overlay { Circle().strokeBorder(Color.ink, lineWidth: 1.5) }
    }
  }

  @ViewBuilder private var middle: some View {
    switch standing.middle {
    case .name(let name): words(name, quiet: true)
    case .note(let note): words(note, quiet: false)
    case .thinking: Thinking()
    case .trouble(let t):
      HStack(spacing: 3) {
        Image(systemName: t.icon).font(.system(size: 11, weight: .semibold))
        words(t.brief, quiet: false)
      }
    }
  }

  private func words(_ text: String, quiet: Bool) -> some View {
    Text(text)
      .font(.system(size: 14, weight: quiet ? .medium : .semibold))
      .foregroundStyle(quiet ? Color.secondary : Color.white)
      .lineLimit(1)
      .minimumScaleFactor(0.7)
  }
}

private struct Thinking: View {
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var on = false

  var body: some View {
    HStack(spacing: 4) {
      ForEach(0..<3, id: \.self) { i in
        Circle().fill(.white).frame(width: 5, height: 5)
          .opacity(still ? 0.6 : on ? 0.9 : 0.3)
          .animation(
            still ? nil : .easeInOut(duration: 0.45).repeatForever().delay(Double(i) * 0.15), value: on)
      }
    }
    .onAppear { on = true }
  }
}

/// Hands a step the watch can't do to the iPhone.
struct WatchHandoff: View {
  let page: String
  let model: WatchModel
  @State private var sent: Bool?

  var body: some View {
    Group {
      switch sent {
      case nil: ProgressView()
      case true?:
        WatchNotice(icon: "iphone", title: "Continue on iPhone", text: "Open Zolvery there to pick up here.")
      case false?:
        WatchNotice(
          icon: "iphone.slash", title: "Can't reach your iPhone",
          text: "Keep it nearby and try again.", action: "Try again"
        ) { Task { await send() } }
      }
    }
    .userActivity(WatchAsk.activity) { a in
      a.title = "Continue in Zolvery"
      a.userInfo = ["path": page]
      a.isEligibleForHandoff = true
    }
    .task { await send() }
  }

  private func send() async {
    sent = nil
    sent = await model.send(page)
  }
}

#if DEBUG
  /// Shows where a scripted touch lands in recordings.
  private struct WatchTouch: View {
    @ObservedObject var launch = WatchLaunch.shared
    let targets: WatchTargets
    let wide: CGFloat

    var body: some View {
      if let t = targets.targets.first(where: { $0.id == launch.touched }) {
        let f = targets.frame(t, width: wide)
        Circle().fill(Color.ink.opacity(0.3)).overlay { Circle().strokeBorder(.white, lineWidth: 2) }
          .frame(width: 26, height: 26)
          .offset(x: f.midX - 13, y: f.midY - 13)
          .allowsHitTesting(false)
      }
    }
  }
#endif
