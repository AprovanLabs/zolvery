package app.aprovan.zolvery;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.widget.RemoteViews;
import java.io.IOException;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * A game on the home screen. The server runs the rules and draws the board. This shows the
 * picture and sends back the cell tapped. See docs/widgets.md.
 */
public class GameWidget extends AppWidgetProvider {
    static final String SHOW = "app.aprovan.zolvery.widget.SHOW";
    static final String TAP = "app.aprovan.zolvery.widget.TAP";
    static final String AGAIN = "app.aprovan.zolvery.widget.AGAIN";
    static final String CHOOSE = "app.aprovan.zolvery.widget.CHOOSE";
    static final String TURN = "turn";
    static final String CELL = "cell";
    static final String SLUG = "slug";
    /** Android allows a foreground broadcast ten seconds. */
    static final long HOLD_MS = 8_000;
    private static final long MOST_WAIT_MS = 1_500;

    private static final Executor WORKER = Executors.newSingleThreadExecutor();
    /** Replaces the worker thread in tests. */
    static Executor worker = WORKER;
    /** Widgets with a request under way. Touched only on the main thread. */
    private static final Set<Integer> busy = new HashSet<>();

    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    interface Screen {
        void draw(int id, RemoteViews views);
    }

    /** Watches every drawing in tests. */
    static Screen watching;

    static void reset() {
        worker = WORKER;
        watching = null;
        busy.clear();
    }

    static Intent intent(Context context, String action, int id) {
        return new Intent(action)
                .setComponent(new ComponentName(context, GameWidget.class))
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        int[] ids;
        if (AppWidgetManager.ACTION_APPWIDGET_UPDATE.equals(action)) {
            ids = intent.getIntArrayExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS);
            action = SHOW;
        } else if (SHOW.equals(action) || TAP.equals(action) || AGAIN.equals(action)
                || CHOOSE.equals(action)) {
            ids = new int[] {intent.getIntExtra(
                    AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)};
        } else {
            super.onReceive(context, intent);
            return;
        }
        if (ids == null || ids.length == 0) return;

        final String what = action;
        final Context app = context.getApplicationContext();
        final Hold hold = new Hold(goAsync(), ids.length);
        WidgetGate.ask(app, open -> {
            for (int id : ids) {
                if (!open) {
                    draw(app, id, new WidgetView(app, id).locked());
                    hold.done();
                } else if (busy.contains(id) && !CHOOSE.equals(what)) {
                    hold.done();
                } else {
                    busy.add(id);
                    worker.execute(() -> {
                        try {
                            run(app, id, what, intent);
                        } finally {
                            MAIN.post(() -> {
                                busy.remove(id);
                                hold.done();
                            });
                        }
                    });
                }
            }
        });
    }

    @Override
    public void onDeleted(Context context, int[] ids) {
        final WidgetStore store = new WidgetStore(context);
        worker.execute(() -> {
            for (int id : ids) store.drop(id);
        });
    }

    /** Keeps the broadcast open until the work ends or Android's patience runs out. */
    private static final class Hold {
        private PendingResult result;
        private int left;

        Hold(PendingResult result, int left) {
            this.result = result;
            this.left = left;
            MAIN.postDelayed(this::release, HOLD_MS);
        }

        void done() {
            if (--left == 0) release();
        }

        private void release() {
            if (result != null) result.finish();
            result = null;
        }
    }

    private static void run(Context app, int id, String what, Intent intent) {
        WidgetStore store = new WidgetStore(app);
        WidgetView view = new WidgetView(app, id);
        WidgetApi api = WidgetApi.of(app);
        JSONObject kept = store.read(id);
        String slug = kept.has("slug") ? kept.optString("slug") : null;
        JSONObject state = kept.optJSONObject("state");
        int turn = kept.optInt("turn");

        if (CHOOSE.equals(what)) {
            String chosen = intent.getStringExtra(SLUG);
            if (chosen != null && !chosen.equals(slug)) {
                slug = chosen;
                state = null;
                store.write(id, slug, null, turn + 1);
                turn++;
            }
            what = SHOW;
        }
        boolean acting = TAP.equals(what) || AGAIN.equals(what);
        // A second tap that arrived while the first was under way.
        if (acting && (state == null || intent.getIntExtra(TURN, -1) != turn)) return;

        try {
            if (SHOW.equals(what) && state != null) {
                try {
                    draw(app, id, view.board(state.getJSONObject("game"), state, turn, true, null));
                    return;
                } catch (JSONException e) {
                    // Asks the server for a fresh picture below.
                }
            }
            if (state == null) draw(app, id, view.loading());
            if (slug == null) {
                JSONArray games = api.games();
                if (games.length() == 0) {
                    draw(app, id, view.failed(app.getString(R.string.widget_none)));
                    return;
                }
                slug = games.getJSONObject(0).getString("slug");
                store.write(id, slug, null, turn);
            }
            String token = state == null || AGAIN.equals(what) ? null : state.optString("token");
            int cell = TAP.equals(what) ? intent.getIntExtra(CELL, -1) : -1;
            JSONObject next = api.play(slug, token, cell);
            JSONObject game = next.getJSONObject("game");
            RemoteViews last = view.board(game, next, turn + 1, true, null);
            JSONObject before = next.optJSONObject("before");
            RemoteViews first = before == null ? null : view.board(game, before, turn, false, null);
            store.write(id, slug, next, turn + 1);
            if (first != null) {
                draw(app, id, first);
                pause(Math.min(next.optLong("wait"), MOST_WAIT_MS));
            }
            draw(app, id, last);
        } catch (IOException | JSONException | RuntimeException e) {
            String words = words(app, e);
            if (state != null) {
                try {
                    draw(app, id, view.board(state.getJSONObject("game"), state, turn, true, words));
                    return;
                } catch (JSONException | RuntimeException broken) {
                    // Falls through to the plain message.
                }
            }
            if (e instanceof WidgetApi.Refused && ((WidgetApi.Refused) e).status == 404) store.drop(id);
            draw(app, id, view.failed(words));
        }
    }

    private static String words(Context app, Exception e) {
        if (e instanceof WidgetApi.Refused) {
            int status = ((WidgetApi.Refused) e).status;
            String said = e.getMessage();
            if (said != null && !said.isEmpty() && (status == 422 || status == 429 || status == 503))
                return said;
        }
        return app.getString(R.string.widget_offline);
    }

    private static void pause(long ms) {
        if (ms <= 0 || worker != WORKER) return;
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private static void draw(Context app, int id, RemoteViews views) {
        if (watching != null) watching.draw(id, views);
        AppWidgetManager.getInstance(app).updateAppWidget(id, views);
    }
}
