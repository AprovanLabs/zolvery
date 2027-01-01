# Widget games are chosen the way games are browsed

- **Status**: accepted.
- **Date**: 2027-01-01

## Context

A widget's game was chosen from a plain list of names. Players expect to scroll through icons and names as they do in the app. Some system pickers show an image exactly as given, and iOS widgets can't scroll.

## Decision

Choosing a widget's game looks like each app's own game browser, limited to what a widget can play.

- The existing `icon` field now points at a finished rounded tile, so a picker that can't style images still looks right. Every item has one. The server draws tiles on request and names each by a digest of its contents, so clients may keep them for good.
- `subtitle` and, at level 2, `section` describe and group items. Both are optional and appear only in the list.
- The website and Android share one page, `/widget/pick`, built from the catalog's own rows, search, and filters. Each choice is a plain link, which an app showing the page catches as a navigation.
- iOS, whose widgets can't scroll or show a web page, is meant to page through a grid of icons inside the widget and to add icons to Edit Widget.

## Alternatives

- A new field for the tile: clients that already read `icon` would have kept the old square image.
- Icons drawn at build time: the server would still have to draw stock tiles or add them to the build, and a tile is cheap to draw.
- A native Android list: it would repeat the catalog's search and filters and need a release for each change.
- Opening the page in the browser on Android: a browser can't hand a choice back without an exported callback.

## Consequences

- The shared page needs a connection. An app showing it keeps its own offline message.
- The shared page reads the list without a widget key, so entries reach it only once the server gives them to that page another way.
- WidgetKit gives a placed widget no identity, so a choice made inside an iOS widget has to be stored against its configuration.
