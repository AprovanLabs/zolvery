import SwiftUI

struct GamesView: View {
  @ObservedObject var model: AppModel
  @ObservedObject var browser: Browser
  @State private var finding = false
  @State private var filtering = false
  @AppStorage("helpSeen") private var helpSeen = false
  @Environment(\.room) private var room
  @FocusState private var typing: Bool

  var body: some View {
    Group {
      if let c = model.catalog, room.wide {
        VStack(spacing: 0) {
          header(c)
          list(c)
        }
      } else if let c = model.catalog {
        list(c)
          .searchable(
            text: $browser.text, isPresented: $finding,
            placement: .navigationBarDrawer(displayMode: .always),
            prompt: "Search \(c.games.count) games")
          // The server reads typos itself, and game names are often made up.
          .autocorrectionDisabled()
      } else if model.offline {
        Notice.offline { Task { await model.reload() } }
      } else {
        ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
      }
    }
    .background(Color.white)
    .sheet(isPresented: $filtering) { FilterSheet(browser: browser) }
    .titled("Zolvery", room)
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      ToolbarItem(placement: .principal) { brand(26, .title3) }
    }
  }

  private func brand(_ size: CGFloat, _ font: Font) -> some View {
    HStack(spacing: 8) {
      Logo(size: size)
      Text("Zolvery").font(font.weight(.bold)).tracking(-0.4).foregroundStyle(Color.ink)
    }
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
  }

  /// The brand and the search field side by side in a wide window, as on the site.
  private func header(_ c: Catalog) -> some View {
    HStack(spacing: 16) {
      brand(32, .title2).clearOfCorner()
      Spacer(minLength: 0)
      HStack(spacing: 8) {
        Image(systemName: "magnifyingglass").foregroundStyle(Color.muted).accessibilityHidden(true)
        TextField("Search \(c.games.count) games", text: $browser.text)
          .foregroundStyle(Color.ink).autocorrectionDisabled().submitLabel(.search)
          .focused($typing).accessibilityIdentifier("search")
        if !browser.text.isEmpty {
          Button { browser.text = "" } label: {
            Image(systemName: "xmark.circle.fill").foregroundStyle(Color.muted)
              .frame(width: 32, height: 40).contentShape(Rectangle())
          }
          .accessibilityLabel("Clear text")
        }
      }
      .padding(.leading, 14).padding(.trailing, 6).frame(maxWidth: 420, minHeight: 44)
      .background(Color.soft, in: Capsule())
      .background {
        Button("Search") { typing = true }.keyboardShortcut("f", modifiers: .command)
          .opacity(0).accessibilityHidden(true)
      }
      if finding {
        Button("Cancel") {
          browser.text = ""
          finding = false
        }
        .font(.body.weight(.medium))
      }
    }
    .padding(.horizontal, room.edge).padding(.top, 12).padding(.bottom, 4)
    .onAppear { finding = false }
    .onChange(of: typing) { _, now in if now { finding = true } }
    .onChange(of: finding) { _, now in if !now { typing = false } }
  }

  private func list(_ c: Catalog) -> some View {
    let b = browser.shown
    return ScrollViewReader { page in
      ScrollView {
        LazyVStack(alignment: .leading, spacing: room.wide ? 32 : 24) {
          if model.offline {
            Label("You're offline. Games need a connection.", systemImage: "wifi.slash")
              .font(.footnote).foregroundStyle(Color.muted).padding(.horizontal, room.edge)
          }
          controls(b)
          if browser.active {
            results(c, b)
          } else {
            home(c)
          }
        }
        .padding(.vertical, room.wide ? 16 : 12)
        .id("top")
      }
      .scrollDismissesKeyboard(.immediately)
      .refreshable { await model.reload() }
      .onChange(of: browser.opened) {
        finding = false
        page.scrollTo("top", anchor: .top)
      }
    }
  }

  /// A choice that empties the search field ends the search. Any other puts the keyboard away.
  private func pick(_ c: Choice) {
    guard !browser.choosing else { return }
    browser.choose(c)
    if c.fresh == true {
      finding = false
    } else if finding {
      UIApplication.shared.sendAction(
        #selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    }
  }

  @ViewBuilder
  private func controls(_ b: Browse) -> some View {
    let ideas = browser.active ? (browser.listing ? b.ideas : []) : (finding ? b.ideas : [])
    if !b.tabs.isEmpty || b.filter != nil || !ideas.isEmpty {
      VStack(alignment: .leading, spacing: 10) {
        if !b.tabs.isEmpty || b.filter != nil {
          if let f = b.filter {
            ChipRow(choices: b.tabs, prefix: "category", choose: pick) {
              Chip(
                label: "Filter", on: f.count > 0, icon: "line.3.horizontal.decrease",
                count: f.count, id: "filter"
              ) { filtering = true }
            }
          } else {
            ChipRow(choices: b.tabs, prefix: "category", choose: pick)
          }
        }
        if browser.active && browser.listing {
          if !b.narrow.isEmpty {
            ChipRow(choices: b.narrow, prefix: "narrow", choose: pick)
              .id(b.narrow.map(\.id).joined(separator: " "))
          }
          if !b.chosen.isEmpty {
            ChipRow(choices: b.chosen, prefix: "chosen", removes: true, choose: pick)
          }
        }
        if !ideas.isEmpty {
          ChipRow(choices: ideas, prefix: "idea", choose: pick)
        }
      }
    }
  }

  @ViewBuilder
  private func results(_ c: Catalog, _ b: Browse) -> some View {
    if let problem = browser.problem {
      Notice(
        icon: "wifi.slash", title: "Couldn't load games", text: problem, action: "Try again",
        other: ("Back to all games", { leave() }), run: { browser.retry() })
    } else if !browser.listing {
      ProgressView().frame(maxWidth: .infinity).padding(.top, 40)
    } else {
      let found = c.listed(b.games)
      if found.isEmpty {
        let e = b.empty
        Notice(
          icon: "magnifyingglass", title: e?.title ?? "No games found",
          text: e?.text ?? "Try another search.", action: e?.action?.label ?? "Clear search",
          run: { if let a = e?.action { pick(a) } else { leave() } })
        if let ways = e?.ways, !ways.choices.isEmpty {
          section(ways.title) {
            Wrap {
              ForEach(ways.choices) { w in
                Chip(label: w.label, id: "way-\(w.id)") { pick(w) }
              }
            }
            .padding(.horizontal, room.edge)
          }
        }
      } else {
        VStack(alignment: .leading, spacing: 4) {
          VStack(alignment: .leading, spacing: 8) {
            if let about = b.about, !about.isEmpty {
              Text(about).font(.subheadline).foregroundStyle(Color.ink)
            }
            Text(b.title).font(.footnote.weight(.semibold)).foregroundStyle(Color.muted)
              .accessibilityAddTraits(.isHeader).accessibilityIdentifier("results-title")
          }
          .padding(.horizontal, room.edge)
          rows(found)
        }
        .opacity(browser.stale ? 0.6 : 1)
        // Quick answers arrive before anything dims.
        .animation(browser.stale ? .easeIn(duration: 0.2).delay(0.4) : nil, value: browser.stale)
      }
    }
  }

  private func leave() {
    browser.reset()
    finding = false
  }

  @ViewBuilder
  private func home(_ c: Catalog) -> some View {
    let waiting = model.tables.filter(\.myTurn)
    if !waiting.isEmpty {
      section("Your turn") {
        if room.wide {
          LazyVGrid(columns: room.grid(2, spacing: 16), spacing: 12) {
            ForEach(waiting.prefix(2)) { t in
              Button { model.visit(Site.path(table: t.id)) } label: {
                TableRow(table: t, catalog: c).padding(.horizontal, 14).padding(.vertical, 4)
                  .background(Color.soft, in: RoundedRectangle(cornerRadius: 14))
              }
              .buttonStyle(Pressed())
            }
          }
          .padding(.horizontal, room.edge)
        } else {
          VStack(spacing: 0) {
            ForEach(waiting.prefix(2)) { t in
              Button { model.visit(Site.path(table: t.id)) } label: { TableRow(table: t, catalog: c) }
                .buttonStyle(Pressed())
            }
          }
          .padding(.horizontal, 16)
        }
      }
    }
    let featured = c.games.filter { $0.featured == true }
    if !featured.isEmpty {
      ScrollView(.horizontal, showsIndicators: false) {
        LazyHStack(spacing: room.wide ? 16 : 14) {
          ForEach(featured.prefix(8)) { g in
            Button { model.open(g) } label: { Feature(game: g, room: room) }
              .buttonStyle(Pressed())
              .contextMenu { GameMenu(model: model, game: g) }
              .accessibilityIdentifier("featured-\(g.slug)")
          }
        }
        .scrollTargetLayout()
      }
      .contentMargins(.horizontal, room.edge, for: .scrollContent)
      .scrollTargetBehavior(.viewAligned)
    }
    if !helpSeen {
      HStack(spacing: 12) {
        Button {
          model.help = true
        } label: {
          HStack(spacing: 12) {
            Image(systemName: "message.fill").font(.title3).foregroundStyle(Color.ink)
            VStack(alignment: .leading, spacing: 2) {
              Text("Play inside Messages").font(.subheadline.weight(.semibold))
                .foregroundStyle(Color.ink)
              Text("Take turns with friends in any chat.").font(.footnote)
                .foregroundStyle(Color.muted)
            }
            Spacer(minLength: 0)
          }
        }
        .buttonStyle(Pressed())
        .accessibilityIdentifier("messages-help")
        Button { withAnimation(.easeOut(duration: 0.15)) { helpSeen = true } } label: {
          Image(systemName: "xmark").font(.footnote.weight(.semibold)).foregroundStyle(Color.muted)
            .frame(width: 32, height: 32)
        }
        .accessibilityLabel("Hide")
      }
      .padding(12)
      .background(Color.soft, in: RoundedRectangle(cornerRadius: 14))
      .padding(.horizontal, room.edge)
    }
    let recent = model.recent.compactMap(c.game)
    if !recent.isEmpty { shelf("Recently played", recent, prefix: "recent") }
    let daily = c.games.filter { $0.daily == true && $0.featured != true }
    if !daily.isEmpty { shelf("Today's puzzles", daily, prefix: "daily", daily: true) }
    section("All games") { grid(c.games) }
  }

  private func grid(_ games: [Game]) -> some View {
    LazyVGrid(
      columns: room.grid(room.tiles, spacing: room.wide ? 16 : 8),
      spacing: room.wide ? 26 : 18
    ) {
      ForEach(games) { g in
        Button { model.open(g) } label: { Tile(game: g, room: room) }
          .buttonStyle(Pressed())
          .contextMenu { GameMenu(model: model, game: g) }
          .accessibilityIdentifier("open-\(g.slug)")
      }
    }
    .padding(.horizontal, room.edge - 4)
  }

  private func section<V: View>(_ title: String, @ViewBuilder _ content: () -> V) -> some View {
    VStack(alignment: .leading, spacing: room.wide ? 14 : 8) {
      Text(title).font((room.wide ? Font.title2 : .title3).weight(.bold)).foregroundStyle(Color.ink)
        .padding(.horizontal, room.edge).accessibilityAddTraits(.isHeader)
      content()
    }
  }

  private func shelf(_ title: String, _ games: [Game], prefix: String, daily: Bool = false)
    -> some View
  {
    section(title) {
      ScrollView(.horizontal, showsIndicators: false) {
        LazyHStack(alignment: .top, spacing: room.wide ? 16 : 12) {
          ForEach(games) { g in
            Button { model.open(g, daily ? g.dailyPath : nil) } label: {
              Tile(game: g, room: room).frame(width: room.wide ? 124 : 80)
            }
            .buttonStyle(Pressed())
            .contextMenu { GameMenu(model: model, game: g) }
            .accessibilityIdentifier("\(prefix)-\(g.slug)")
          }
        }
        .padding(.horizontal, room.edge)
      }
    }
  }

  @ViewBuilder
  private func rows(_ games: [Game]) -> some View {
    if room.wide {
      LazyVGrid(columns: room.grid(room.rows, spacing: 28), spacing: 8) {
        ForEach(games) { g in row(g) }
      }
      .padding(.horizontal, room.edge).padding(.top, 6)
    } else {
      LazyVStack(spacing: 0) {
        ForEach(games) { g in
          row(g)
          if g != games.last { Divider().padding(.leading, 72) }
        }
      }
      .padding(.horizontal, 16)
    }
  }

  private func row(_ g: Game) -> some View {
    Button { model.open(g) } label: {
      HStack(spacing: 12) {
        GameIcon(game: g, size: room.wide ? 72 : 60)
        VStack(alignment: .leading, spacing: 2) {
          Text(g.name).font(.body.weight(.semibold)).foregroundStyle(Color.ink).lineLimit(1)
          if let d = g.description, !d.isEmpty {
            Text(d).font(.subheadline).foregroundStyle(Color.muted).lineLimit(2)
          }
          if !g.facts.isEmpty {
            Text(g.facts).font(.caption).foregroundStyle(Color.muted)
          }
        }
        Spacer(minLength: 0)
      }
      .padding(.vertical, 10)
      .accessibilityElement(children: .combine)
    }
    .buttonStyle(Pressed())
    .contextMenu { GameMenu(model: model, game: g) }
    .accessibilityIdentifier("open-\(g.slug)")
  }
}

private struct Tile: View {
  let game: Game
  let room: Room
  var body: some View {
    if room.wide {
      GameTile(name: game.name, gap: 8, font: .subheadline.weight(.medium)) {
        GameIcon(game: game, size: room.icon)
      }
    } else {
      GameTile(name: game.name) { GameIcon(game: game, size: room.icon) }
    }
  }
}

private struct Feature: View {
  let game: Game
  let room: Room
  var body: some View {
    HStack(spacing: room.wide ? 18 : 14) {
      GameIcon(game: game, size: room.wide ? 112 : 88)
      VStack(alignment: .leading, spacing: 4) {
        Text(game.name).font(room.wide ? .title3.weight(.semibold) : .headline)
          .foregroundStyle(Color.ink).lineLimit(1)
        Text(game.description ?? game.facts).font(.subheadline).foregroundStyle(Color.muted)
          .lineLimit(2, reservesSpace: true)
        Text("Play").font(.footnote.weight(.semibold)).foregroundStyle(.white)
          .padding(.horizontal, 16).frame(height: 30).background(Color.ink, in: Capsule())
          .padding(.top, 4)
      }
      Spacer(minLength: 0)
    }
    .padding(room.wide ? 18 : 14)
    .containerRelativeFrame(.horizontal) { [room] w, _ in room.feature(w, gap: 16) }
    .background(Color.soft, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
    .accessibilityElement(children: .combine)
  }
}

struct GameMenu: View {
  let model: AppModel
  let game: Game
  var body: some View {
    if let q = game.quick {
      Button("Play now", systemImage: "play.fill") { model.open(game, q) }
    }
    if let i = game.invite {
      Button("Invite with a link", systemImage: "person.badge.plus") { model.open(game, i) }
    }
    if let d = game.dailyPath {
      Button("Today's puzzle", systemImage: "calendar") { model.open(game, d) }
    }
    Button("Share", systemImage: "square.and.arrow.up") { model.share(game) }
  }
}
