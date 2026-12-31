# 0081. Profile pictures rebuilt as small PNGs

- **Status**: accepted. Extends [0016](0016-ai-budget-and-moderation.md) and [0021](0021-terms-before-sharing.md).
- **Date**: 2026-12-31

## Context

Players want a picture of their own beside their name. Photos carry locations and other metadata, decoding arbitrary images is costly and risky on a small server, and the rasterizer that draws link previews reads only raw pixels.

## Decision

The browser crops a chosen picture and encodes a 240×240 PNG. The server accepts only 8-bit RGB or RGBA PNGs of exactly that size, checks every chunk, inflates within a fixed bound, and writes a new opaque RGB PNG from the pixels. Nothing else in the upload is kept. Files go in a folder of their own through `openBlobs`, and each upload gets a random id.

`account.picture` is a sharing action, so uploading needs the current terms. Removing a picture doesn't.

The shared `Avatar` takes a player's id and looks pictures up in batches, so the many answers that name players stay as they are. Other server features use `PICTURES`, which returns the id of a public picture and its pixels as square RGB.

Each upload also stores a 192×192 copy as deflated raw RGB, the format previews already use for game icons. Reading it takes one inflate and about 110 KB, and it shares the PNG's lifetime.

A picture is one more kind of report target, named by its upload. Moderators hide and restore it like other content. While it is hidden its owner can't upload another.

## Alternatives

- JPEG or WebP: smaller files, but the server would need a decoder for them to rebuild the picture.
- Decoding the stored PNG when a preview is drawn: saves disk, but costs several times more on each drawing.
- A native image library on the server: too heavy for the container.
- Adding the picture to every answer that names a player: many contracts to change, and live tables would show stale pictures.
- Deleting a moderated picture for good: a mistake couldn't be undone, and the owner could upload it again at once.

## Consequences

- A photo and its copy take roughly 150 KB together. `BUDGET.pictures` caps the total, past which only replacements are accepted.
- Browsers may keep a removed picture for up to 10 minutes.
- Pictures inside game views stay out of reach, since frames load nothing from the network.
- The terms already cover anything others can see, so their text and version are unchanged.
