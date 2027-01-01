# Widget pushes

Tells a device's widgets to refresh when one of its player's matches changes. The push holds no content. Clients follow [the widget contract](../../../../docs/widget-contract.md#requests).

- A keyed request to a widget entry may carry `push`. Any transport of [notifications](../notifications/README.md) with `wake` takes it. APNs sends push type `widgets` to `<bundle id>.push-type.widgets` over the connection notifications use. It needs no notification permission. FCM sends an empty data message at normal priority to the Android app.
- One address is kept beside each [widget key](../widgetkeys/README.md) and ends with it. A request without `push` leaves it alone, so another device can share the key. An address belongs to the key that sent it last.
- Every saved move, forfeit, start, and rematch request counts, for everyone seated. Before sending, the match has to be one `TABLES.recent` lists for that player, which leaves out live tables and blocked players.
- A device hears nothing of a change it made itself or has fetched since.
- Changes close together go out once. `BUDGET.widgetPush` sets the wait, the gap between pushes to one device, and the daily cap, since WidgetKit rations reloads. Counts live in memory, and timed refreshes cover whatever is dropped.
