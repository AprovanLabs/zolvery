import SwiftUI

struct GamesView: View {
  @ObservedObject var model: AppModel
  @ObservedObject var browser: Browser
  @State private var finding = false
  @State private var filtering = false
  @AppStorage("helpSeen") private var helpSeen = false

  var body: some View {
    Group {
      if let c = model.catalog {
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
    .navigationTitle("Zolvery")
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      ToolbarItem(placement: .principal) {
        HStack(spacing: 8) {
          Logo(size: 26)
          Text("Zolvery").font(.title3.weight(.bold)).tracking(-0.4).foregroundStyle(Color.ink)
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
      }
    }
  }

  private func list(_ c: Catalog) -> some View {
    let b = browser.shown
    return ScrollViewReader { page in
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 24) {
          if model.offline {
            Label("You're offline. Games need a connection.", systemImage: "wifi.slash")
              .font(.footnote).foregroundStyle(Color.muted).padding(.horizontal, 16)
          }
          controls(b)
          if browser.active {
            results(c, b)
          } else {
            home(c)
          }
        }
        .padding(.vertical, 12)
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
            .padding(.horizontal, 16)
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
          .padding(.horizontal, 16)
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
        VStack(spacing: 0) {
          ForEach(waiting.prefix(2)) { t in
            Button { model.visit(Site.path(table: t.id)) } label: { TableRow(table: t, catalog: c) }
              .buttonStyle(Pressed())
          }
        }
        .padding(.horizontal, 16)
      }
    }
    let featured = c.games.filter { $0.featured == true }
    if !featured.isEmpty {
      ScrollView(.horizontal, showsIndicators: false) {
        LazyHStack(spacing: 14) {
          ForEach(featured.prefix(8)) { g in
            Button { model.open(g) } label: { Feature(game: g) }
              .buttonStyle(Pressed())
              .contextMenu { GameMenu(model: model, game: g) }
              .accessibilityIdentifier("featured-\(g.slug)")
          }
        }
        .scrollTargetLayout()
      }
      .contentMargins(.horizontal, 16, for: .scrollContent)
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
      .padding(.horizontal, 16)
    }
    let recent = model.recent.compactMap(c.game)
    if !recent.isEmpty { shelf("Recently played", recent, prefix: "recent") }
    let daily = c.games.filter { $0.daily == true && $0.featured != true }
    if !daily.isEmpty { shelf("Today's puzzles", daily, prefix: "daily", daily: true) }
    section("All games") { grid(c.games) }
  }

  private func grid(_ games: [Game]) -> some View {
    LazyVGrid(
      columns: Array(repeating: GridItem(.flexible(), spacing: 8, alignment: .top), count: 4),
      spacing: 18
    ) {
      ForEach(games) { g in
        Button { model.open(g) } label: { Tile(game: g) }
          .buttonStyle(Pressed())
          .contextMenu { GameMenu(model: model, game: g) }
          .accessibilityIdentifier("open-\(g.slug)")
      }
    }
    .padding(.horizontal, 12)
  }

  private func section<V: View>(_ title: String, @ViewBuilder _ content: () -> V) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      Text(title).font(.title3.weight(.bold)).foregroundStyle(Color.ink)
        .padding(.horizontal, 16).accessibilityAddTraits(.isHeader)
      content()
    }
  }

  private func shelf(_ title: String, _ games: [Game], prefix: String, daily: Bool = false)
    -> some View
  {
    section(title) {
      ScrollView(.horizontal, showsIndicators: false) {
        LazyHStack(alignment: .top, spacing: 12) {
          ForEach(games) { g in
            Button { model.open(g, daily ? g.dailyPath : nil) } label: {
              Tile(game: g).frame(width: 80)
            }
            .buttonStyle(Pressed())
            .contextMenu { GameMenu(model: model, game: g) }
            .accessibilityIdentifier("\(prefix)-\(g.slug)")
          }
        }
        .padding(.horizontal, 16)
      }
    }
  }

  private func rows(_ games: [Game]) -> some View {
    LazyVStack(spacing: 0) {
      ForEach(games) { g in
        Button { model.open(g) } label: {
          HStack(spacing: 12) {
            GameIcon(game: g, size: 60)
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
        if g != games.last { Divider().padding(.leading, 72) }
      }
    }
    .padding(.horizontal, 16)
  }
}

private struct Tile: View {
  let game: Game
  var body: some View {
    VStack(spacing: 6) {
      GameIcon(game: game, size: 72)
      Text(game.name).font(.caption.weight(.medium)).foregroundStyle(Color.ink)
        .lineLimit(2).multilineTextAlignment(.center)
    }
    .frame(maxWidth: .infinity)
  }
}

private struct Feature: View {
  let game: Game
  var body: some View {
    HStack(spacing: 14) {
      GameIcon(game: game, size: 88)
      VStack(alignment: .leading, spacing: 4) {
        Text(game.name).font(.headline).foregroundStyle(Color.ink).lineLimit(1)
        Text(game.description ?? game.facts).font(.subheadline).foregroundStyle(Color.muted)
          .lineLimit(2, reservesSpace: true)
        Text("Play").font(.footnote.weight(.semibold)).foregroundStyle(.white)
          .padding(.horizontal, 16).frame(height: 30).background(Color.ink, in: Capsule())
          .padding(.top, 4)
      }
      Spacer(minLength: 0)
    }
    .padding(14)
    .containerRelativeFrame(.horizontal) { w, _ in w - 40 }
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

/// Zolvery's logo, drawn by `pnpm icons`.
struct Logo: View {
  var size: CGFloat = 32
  var body: some View {
    Image("Logo").resizable().frame(width: size, height: size)
      .clipShape(RoundedRectangle(cornerRadius: size * 0.22, style: .continuous))
      .accessibilityHidden(true)
  }
}
