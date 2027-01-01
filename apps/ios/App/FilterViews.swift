import SwiftUI

/// One choice in a row of filters.
struct Chip: View {
  let label: String
  var on = false
  var icon: String?
  var count: Int?
  var removes = false
  var id = ""
  let run: () -> Void

  var body: some View {
    Button {
      Haptics.play(.tap)
      run()
    } label: {
      HStack(spacing: 6) {
        if let icon { Image(systemName: icon).font(.footnote.weight(.semibold)) }
        Text(label).lineLimit(1)
        if let count, count > 0 {
          Text("\(count)").font(.footnote.weight(.semibold))
            .foregroundStyle(on ? Color.white.opacity(0.8) : Color.muted)
        }
        if removes { Image(systemName: "xmark").font(.caption2.weight(.bold)) }
      }
      .font(.subheadline.weight(.medium))
      .foregroundStyle(on ? Color.white : Color.ink)
      .padding(.horizontal, 14).frame(height: 36)
      .background(on ? Color.ink : Color.soft, in: Capsule())
    }
    .buttonStyle(Pressed())
    .accessibilityLabel(removes ? "Remove \(label)" : label)
    .accessibilityValue(count.map { $0 > 0 ? "\($0)" : "" } ?? "")
    .accessibilityAddTraits(on ? .isSelected : [])
    .accessibilityIdentifier(id)
  }
}

/// A row of chips that scrolls sideways.
struct ChipRow<Lead: View>: View {
  let choices: [Choice]
  let prefix: String
  var removes = false
  let choose: (Choice) -> Void
  @ViewBuilder var lead: () -> Lead

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 8) {
        lead()
        ForEach(choices) { c in
          Chip(
            label: c.label, on: c.isOn, count: c.count, removes: removes, id: "\(prefix)-\(c.id)"
          ) { choose(c) }
        }
      }
      .padding(.horizontal, 16)
    }
  }
}

extension ChipRow where Lead == EmptyView {
  init(choices: [Choice], prefix: String, removes: Bool = false, choose: @escaping (Choice) -> Void) {
    self.init(choices: choices, prefix: prefix, removes: removes, choose: choose) { EmptyView() }
  }
}

/// Lays chips out in lines, wrapping at the edge.
struct Wrap: Layout {
  var spacing: CGFloat = 8

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let width = proposal.width ?? .infinity
    let spots = place(subviews, width)
    let right = spots.map(\.maxX).max() ?? 0
    return CGSize(width: width.isFinite ? width : right, height: spots.map(\.maxY).max() ?? 0)
  }

  func placeSubviews(
    in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()
  ) {
    for (v, r) in zip(subviews, place(subviews, bounds.width)) {
      v.place(
        at: CGPoint(x: bounds.minX + r.minX, y: bounds.minY + r.minY),
        proposal: ProposedViewSize(r.size))
    }
  }

  private func place(_ subviews: Subviews, _ width: CGFloat) -> [CGRect] {
    var x: CGFloat = 0
    var y: CGFloat = 0
    var line: CGFloat = 0
    return subviews.map { v in
      var size = v.sizeThatFits(.unspecified)
      size.width = min(size.width, width)
      if x > 0 && x + size.width > width {
        x = 0
        y += line + spacing
        line = 0
      }
      let r = CGRect(origin: CGPoint(x: x, y: y), size: size)
      x += size.width + spacing
      line = max(line, size.height)
      return r
    }
  }
}

/// Every filter the server offers.
struct FilterSheet: View {
  @ObservedObject var browser: Browser
  @Environment(\.dismiss) private var dismiss
  @State private var unfolded: Set<String> = []

  var body: some View {
    NavigationStack {
      Group {
        if let f = browser.shown.filter {
          ScrollView {
            VStack(alignment: .leading, spacing: 24) {
              ForEach(f.groups) { group($0) }
            }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
          }
          .safeAreaInset(edge: .bottom, spacing: 0) { foot(f) }
          .navigationTitle(f.title)
        } else {
          Color.white.onAppear { dismiss() }
        }
      }
      .background(Color.white)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarTrailing) {
          Button { dismiss() } label: { Image(systemName: "xmark") }
            .accessibilityLabel("Close").accessibilityIdentifier("filter-close")
        }
      }
    }
    .tint(.ink)
    .presentationDragIndicator(.visible)
  }

  @ViewBuilder
  private func group(_ g: FilterGroup) -> some View {
    if g.kind == "many" {
      VStack(spacing: 0) {
        ForEach(g.choices) { c in
          Toggle(c.label, isOn: Binding(get: { c.isOn }, set: { _ in browser.choose(c) }))
            .tint(.green).foregroundStyle(Color.ink)
            .frame(minHeight: 48)
            .accessibilityIdentifier("filter-\(g.id)-\(c.id)")
          if c.id != g.choices.last?.id { Divider() }
        }
      }
      .accessibilityElement(children: .contain)
      .accessibilityLabel(g.title)
    } else {
      let open = unfolded.contains(g.id)
      let choices = open ? g.choices : g.folded
      VStack(alignment: .leading, spacing: 10) {
        Text(g.title).font(.headline).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
        Wrap {
          ForEach(choices) { c in
            Chip(label: c.label, on: c.isOn, id: "filter-\(g.id)-\(c.id)") { browser.choose(c) }
          }
        }
        if choices.count < g.choices.count {
          Button(g.more ?? "More") {
            withAnimation(.easeOut(duration: 0.15)) { _ = unfolded.insert(g.id) }
          }
          .font(.subheadline.weight(.semibold)).foregroundStyle(Color.ink)
          .frame(minHeight: 36)
          .accessibilityIdentifier("filter-\(g.id)-more")
        }
      }
    }
  }

  private func foot(_ f: Browse.Filter) -> some View {
    VStack(spacing: 0) {
      Divider()
      HStack(spacing: 10) {
        if let problem = browser.problem {
          Text(problem).font(.footnote).foregroundStyle(Color.muted)
            .frame(maxWidth: .infinity, alignment: .leading)
          Button("Try again") { browser.retry() }.buttonStyle(Filled())
        } else {
          if let clear = f.clear {
            Button(clear.label) { browser.choose(clear) }.buttonStyle(Quiet())
              .accessibilityIdentifier("filter-clear")
          }
          Button(f.done) { dismiss() }.buttonStyle(Filled(wide: true))
            .accessibilityIdentifier("filter-done")
        }
      }
      .padding(.horizontal, 16).padding(.vertical, 10)
    }
    .background(Color.white)
  }
}
