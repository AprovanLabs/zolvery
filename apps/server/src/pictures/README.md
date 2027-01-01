# Profile pictures

Account holders add, crop, replace, and remove a profile picture on `/account`. See [decision 0081](../../../../docs/decisions/0081-profile-pictures.md).

- The browser crops the picture and sends a 240×240 PNG. The server decodes it in `core/png.ts`, lays it over white, and writes a new RGB PNG that holds only pixels.
- At upload the server also stores a 192×192 copy for drawing link previews, as deflated raw RGB. That is the format of previews' `icon.rgb`, shared through `packPixels()` and `unpackPixels()`. The copy is about 110 KB once inflated, is never served, and is replaced and deleted with the PNG.
- Files live in the `pictures` storage folder (`DATA_DIR/pictures` by default) through `keptBlobs()` in `core/uploads.ts`. Each upload gets a random id and the address `/api/pictures/<id>.png`.
- `account.picture` in `SHARING` guards uploads, so they need the current terms. Removing needs only `account.edit`.
- `BUDGET.pictures` holds the rate limits and the cap on total storage.
- Uploading, removing, hiding, and restoring each read and write the row in one transaction, so a moderator's removal and its owner's change can't cross.
- [Moderation](../moderation/README.md) takes reports about one upload. A removed picture stays stored for moderators, and its owner can't add another until it is restored. If the owner deletes it through the API meanwhile, the restriction remains.

## Use it from another feature

List `pictures` in `after` and get `PICTURES` from `service.ts`.

```ts
const pictures = app.services.get(PICTURES);
const id = pictures.of(player); // null without a public picture
const px = id && (await pictures.pixels(id)); // PIXELS_SIDE square RGB
if (px) canvas.paste(px, PIXELS_SIDE, x, y);
```

`pixels(id)` inflates the stored copy. `pixels(id, side)` also resizes it, up to twice `PIXELS_SIDE`. Ask only for the pictures a drawing shows, and draw the usual fallback on null.

[Link previews](../previews/README.md#profile-pictures) draw them on the cards for tables, top five places, and shared entries.

`of` and `pixels` answer for an anonymous visitor. Put the id in any cache key, since it changes with each upload and disappears when the picture is removed or its owner is hidden. `picturePath(id)` from `zolvery/platform` is the address. Responses carry `cross-origin-resource-policy: same-origin`.

On the web, `<Avatar name={p.name} player={p.id} />` shows the picture or the initial. Avatars ask `GET /api/pictures` together.

## API

Types are in `packages/kit/src/platform/pictures.ts`.
