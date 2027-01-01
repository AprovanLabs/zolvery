import SwiftUI

struct GamesView: View {
  @ObservedObject var model: AppModel
  @State private var search = ""
  @State private var category: String?
  @AppStorage("helpSeen") private var helpSeen = false

  var body: some View {
    Group {
      if let c = model.catalog {
        list(c)
          .searchable(
            text: $search, placement: .navigationBarDrawer(displayMode: .always),
            prompt: "Search \(c.games.count) games")
      } else if model.offline {
        Notice.offline { Task { await model.reload() } }
      } else {
        ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
      }
    }
    .background(Color.white)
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
    ScrollView {
      LazyVStack(alignment: .leading, spacing: 24) {
        if model.offline {
          Label("You're offline. Games need a connection.", systemImage: "wifi.slash")
            .font(.footnote).foregroundStyle(Color.muted).padding(.horizontal, 16)
        }
        if !search.trimmingCharacters(in: .whitespaces).isEmpty {
          let found = c.games.filter { $0.matches(search) }
          if found.isEmpty {
            ContentUnavailableView.search(text: search)
          } else {
            rows(found)
          }
        } else {
          chips(c)
          if let category {
            rows(c.games.filter { $0.category == category })
          } else {
            home(c)
          }
        }
      }
      .padding(.vertical, 12)
    }
    .scrollDismissesKeyboard(.immediately)
    .refreshable { await model.reload() }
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

  private func chips(_ c: Catalog) -> some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 8) {
        chip("All", nil)
        ForEach(c.categories) { chip($0.name, $0.id) }
      }
      .padding(.horizontal, 16)
    }
  }

  private func chip(_ name: String, _ id: String?) -> some View {
    let on = category == id
    return Button {
      Haptics.play(.tap)
      withAnimation(.easeOut(duration: 0.12)) { category = id }
    } label: {
      Text(name).font(.subheadline.weight(.medium))
        .foregroundStyle(on ? Color.white : Color.ink)
        .padding(.horizontal, 14).frame(height: 36)
        .background(on ? Color.ink : Color.soft, in: Capsule())
    }
    .buttonStyle(Pressed())
    .accessibilityAddTraits(on ? .isSelected : [])
    .accessibilityIdentifier("category-\(id ?? "all")")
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
