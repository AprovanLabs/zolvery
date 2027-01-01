package app.aprovan.zolvery;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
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
    private static final String RESUME = "app.aprovan.zolvery.widget.RESUME";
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
        WidgetJob.reset();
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
        final Hold hold = new Hold(goAsync());
        WidgetJob.run(app, hold::release, done -> {
            handle(app, what, intent, ids, () -> {
                hold.release();
                done.run();
            });
        });
    }

    /** Shows again the widgets that waited for the network. A tap that failed isn't repeated. */
    static void resume(Context app, int[] ids, Runnable done) {
        handle(app, RESUME, new Intent(RESUME), ids, done);
    }

    private static void handle(Context app, String what, Intent intent, int[] ids, Runnable done) {
        final int[] left = {ids.length};
        final Runnable one = () -> {
            if (--left[0] == 0) done.run();
        };
        WidgetGate.ask(app, open -> {
            for (int id : ids) {
                if (!open) {
                    WidgetJob.await(app, id, false);
                    draw(app, id, new WidgetView(app, id).locked());
                    one.run();
                } else if (busy.contains(id) && !CHOOSE.equals(what)) {
                    one.run();
                } else {
                    busy.add(id);
                    worker.execute(() -> {
                        try {
                            run(app, id, what, intent);
                        } finally {
                            MAIN.post(() -> {
                                busy.remove(id);
                                one.run();
                            });
                        }
                    });
                }
            }
        });
    }

    @Override
    public void onAppWidgetOptionsChanged(
            Context context, AppWidgetManager manager, int id, Bundle options) {
        onReceive(context, intent(context, SHOW, id));
    }

    @Override
    public void onDeleted(Context context, int[] ids) {
        final WidgetStore store = new WidgetStore(context);
        worker.execute(() -> {
            for (int id : ids) {
                store.drop(id);
                WidgetJob.await(context.getApplicationContext(), id, false);
            }
        });
    }

    /** Keeps the broadcast open until a job takes over, the work ends, or Android's patience runs out. */
    private static final class Hold {
        private PendingResult result;
        private final Runnable late = this::release;

        Hold(PendingResult result) {
            this.result = result;
            MAIN.postDelayed(late, HOLD_MS);
        }

        void release() {
            MAIN.removeCallbacks(late);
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
        if (RESUME.equals(what)) {
            if (!WidgetFailure.opens(app)) {
                WidgetFailure.note("Network isn't open yet");
                return;
            }
            what = SHOW;
        }
        boolean acting = TAP.equals(what) || AGAIN.equals(what);
        // A second tap that arrived while the first was under way.
        if (acting && (state == null || intent.getIntExtra(TURN, -1) != turn)) return;

        final long began = SystemClock.elapsedRealtime();
        WidgetJob.await(app, id, false);
        try {
            if (SHOW.equals(what) && state != null) {
                try {
                    draw(app, id, view.board(state, state, turn, true, null));
                    return;
                } catch (JSONException e) {
                    WidgetFailure.warn("Couldn't draw a kept game", e);
                    // Asks the server for a fresh picture below.
                }
            }
            if (state == null) draw(app, id, view.loading());
            if (slug == null) {
                JSONArray games = api.games();
                if (games.length() == 0) {
                    draw(app, id, view.none());
                    return;
                }
                slug = games.getJSONObject(0).getString("slug");
                store.write(id, slug, null, turn);
            }
            String token = state == null || AGAIN.equals(what) ? null : state.optString("token");
            int cell = TAP.equals(what) ? intent.getIntExtra(CELL, -1) : -1;
            JSONObject next = api.play(slug, token, cell);
            RemoteViews last = view.board(next, next, turn + 1, true, null);
            JSONObject before = next.optJSONObject("before");
            RemoteViews first = before == null ? null : view.board(next, before, turn, false, null);
            store.write(id, slug, next, turn + 1);
            if (first != null) {
                draw(app, id, first);
                pause(Math.min(next.optLong("wait"), MOST_WAIT_MS));
            }
            draw(app, id, last);
        } catch (IOException | JSONException | RuntimeException e) {
            WidgetBar.Trouble trouble = WidgetFailure.of(
                    app,
                    what.substring(what.lastIndexOf('.') + 1) + (slug == null ? "" : " " + slug),
                    e,
                    SystemClock.elapsedRealtime() - began);
            if (trouble.waits) WidgetJob.await(app, id, true);
            if (state != null) {
                try {
                    draw(app, id, view.board(state, state, turn, true, trouble));
                    return;
                } catch (JSONException | RuntimeException broken) {
                    WidgetFailure.warn("Couldn't draw a kept game", broken);
                    // Falls through to the plain message.
                }
            }
            if (e instanceof WidgetApi.Refused && ((WidgetApi.Refused) e).status == 404) store.drop(id);
            draw(app, id, view.failed(trouble));
        }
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
