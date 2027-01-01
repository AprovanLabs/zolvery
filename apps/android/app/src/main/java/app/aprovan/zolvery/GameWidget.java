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
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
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
    static final String ACT = "app.aprovan.zolvery.widget.ACT";
    static final String CHOOSE = "app.aprovan.zolvery.widget.CHOOSE";
    private static final String RESUME = "app.aprovan.zolvery.widget.RESUME";
    private static final String REFRESH = "app.aprovan.zolvery.widget.REFRESH";
    /** A refresh after the key changed, which waits behind other work. */
    private static final String REKEYED = "app.aprovan.zolvery.widget.REKEYED";
    /** An answer this young is reused in place of asking again. */
    static final long REUSE_MS = 10_000;
    static final String TURN = "turn";
    static final String CELL = "cell";
    static final String SLUG = "slug";
    /** The action of a spot on a stage. */
    static final String SPOT = "spot";
    /** Android allows a foreground broadcast ten seconds. */
    static final long HOLD_MS = 8_000;
    private static final long MOST_WAIT_MS = 1_500;

    private static final Executor WORKER = Executors.newSingleThreadExecutor();
    /** Replaces the worker thread in tests. */
    static Executor worker = WORKER;
    /** Widgets with a request under way. Touched only on the main thread. */
    private static final Set<Integer> busy = new HashSet<>();
    /** Widgets only looking for news. A tap meanwhile waits its turn. */
    private static final Set<Integer> looking = new HashSet<>();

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
        looking.clear();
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
                || ACT.equals(action)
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
            boolean again = REKEYED.equals(what), quiet = again || REFRESH.equals(what);
            for (int id : ids) {
                if (!open) {
                    WidgetJob.await(app, id, false);
                    // A refresh nobody asked for leaves the board be, unless it is no longer theirs.
                    if (!quiet || forget(app, id)) draw(app, id, new WidgetView(app, id).locked());
                    one.run();
                } else if (busy.contains(id) && !CHOOSE.equals(what) && !quiet) {
                    one.run();
                } else if (quiet && !again && (busy.contains(id) || looking.contains(id))) {
                    one.run();
                } else {
                    final Set<Integer> among = quiet ? looking : busy;
                    among.add(id);
                    worker.execute(() -> {
                        try {
                            run(app, id, what, intent);
                        } finally {
                            MAIN.post(() -> {
                                among.remove(id);
                                one.run();
                            });
                        }
                    });
                }
            }
        });
    }

    /** Discards an answer kept from another key. */
    private static boolean forget(Context app, int id) {
        WidgetStore store = new WidgetStore(app);
        JSONObject kept = store.read(id);
        if (!foreign(app, kept)) return false;
        store.write(id, kept.optString("slug"), null, kept.optInt("turn") + 1);
        return true;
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
            WidgetJob.plan(context.getApplicationContext());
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

    /** The digest of the key held, or "" without one. */
    private static String mark(Context app) {
        String key = WidgetKey.held(app);
        return key == null ? "" : WidgetKey.digest(key);
    }

    /** Whether a kept answer for an entry came with another key than the one held. */
    private static boolean foreign(Context app, JSONObject kept) {
        return WidgetKey.isEntry(kept.optString("slug")) && kept.has("state")
                && !kept.optString("key").equals(mark(app));
    }

    private static void run(Context app, int id, String what, Intent intent) {
        WidgetStore store = new WidgetStore(app);
        WidgetView view = new WidgetView(app, id);
        WidgetApi api = WidgetApi.of(app);
        JSONObject kept = store.read(id);
        String slug = kept.has("slug") ? kept.optString("slug") : null;
        JSONObject state = kept.optJSONObject("state");
        int turn = kept.optInt("turn");
        long at = kept.optLong("at");
        String mark = kept.optString("key");
        WidgetStage stage = WidgetStage.of(state);
        int[] asked = WidgetStage.kept(kept.optJSONArray("room"));
        int[] room = view.stageRoom();

        final boolean chose = CHOOSE.equals(what);
        if (chose) {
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
        boolean quiet = REFRESH.equals(what) || REKEYED.equals(what);
        if (quiet && state == null && !WidgetKey.isEntry(slug)) return;
        if (state != null && foreign(app, kept)) {
            state = null;
            store.write(id, slug, null, ++turn);
            what = quiet ? REFRESH : SHOW;
        }
        boolean acting = TAP.equals(what) || AGAIN.equals(what) || ACT.equals(what);
        // A second tap that arrived while the first was under way.
        if (acting && (state == null || intent.getIntExtra(TURN, -1) != turn)) return;

        int cell = TAP.equals(what) ? intent.getIntExtra(CELL, -1) : -1;
        String action = null;
        if (ACT.equals(what)) {
            String spot = intent.getStringExtra(SPOT);
            JSONObject offered = state.optJSONObject("action");
            if (spot != null ? stage == null || !stage.offers(spot) : offered == null) return;
            action = spot != null ? spot : offered.optString("id");
        }
        boolean refreshes = WidgetBar.refreshes(state);
        boolean looking = refreshes && (!acting || (TAP.equals(what) && cell < 0));
        long age = System.currentTimeMillis() - at;
        boolean fresh = age >= 0 && age < REUSE_MS;
        if (quiet && state != null && (!refreshes || fresh)) return;
        if (acting && looking && fresh) return;
        boolean entry = WidgetKey.isEntry(slug) || refreshes;
        // A tap means what the stage on screen showed, so it goes with the room that stage was made for.
        boolean resized = SHOW.equals(what) && stage != null && room != null && !Arrays.equals(room, asked);
        api.room = acting && !AGAIN.equals(what) && stage != null ? asked : room;
        store.room = api.room;

        final long began = SystemClock.elapsedRealtime();
        if (!quiet) WidgetJob.await(app, id, false);
        try {
            if (SHOW.equals(what) && state != null) {
                try {
                    draw(app, id, view.board(state, state, turn, true, null));
                    if ((!refreshes || fresh) && !resized) return;
                } catch (JSONException e) {
                    WidgetFailure.warn("Couldn't draw a kept game", e);
                    // Asks the server for a fresh picture below.
                    if (entry) state = null;
                }
            }
            if (state == null && !quiet) draw(app, id, view.loading());
            if (slug == null) {
                JSONArray games = api.games();
                if (games.length() == 0) {
                    draw(app, id, view.none());
                    return;
                }
                slug = games.getJSONObject(0).getString("slug");
                store.write(id, slug, null, turn);
                entry = WidgetKey.isEntry(slug);
            }
            String token = state == null || AGAIN.equals(what) ? null : state.optString("token");
            boolean silent = !acting && entry;
            JSONObject next;
            try {
                next = api.play(slug, token, cell, action, silent);
            } catch (WidgetApi.Refused e) {
                // A game leaves the widget when it is removed or mini mode is turned off.
                boolean gone = e.status == 404;
                if (!WidgetApi.refuses(e) || !(entry || gone)) throw e;
                boolean bare = token == null || api.bared || !entry;
                if (!bare) {
                    state = null;
                    store.write(id, slug, null, ++turn);
                }
                token = null;
                api.room = store.room = room;
                try {
                    if (bare) throw e;
                    next = api.play(slug, null, -1, null, silent);
                } catch (WidgetApi.Refused lost) {
                    if (lost.status != 404) throw lost;
                    String other = other(api.games(), slug);
                    if (other == null) throw lost;
                    slug = other;
                    store.write(id, slug, null, ++turn);
                    next = api.play(slug, null, -1, null, silent);
                }
            }
            long now = System.currentTimeMillis();
            String by = api.used == null ? "" : WidgetKey.digest(api.used);
            if (WidgetKey.isEntry(slug) && !by.equals(mark(app))) {
                // Another key arrived meanwhile.
                store.write(id, slug, null, ++turn);
                run(app, id, REFRESH, intent);
                return;
            }
            if (next.optBoolean("same")) {
                if (token == null || state == null || !by.equals(mark))
                    throw new JSONException("Nothing to keep");
                if (WidgetBar.refreshes(next)) state.put("refresh", next.get("refresh"));
                store.write(id, slug, state, turn, now, by);
                // Clears what an earlier tap said went wrong.
                draw(app, id, view.board(state, state, turn, true, null));
                return;
            }
            RemoteViews last = view.board(next, next, turn + 1, true, null);
            JSONObject before = next.optJSONObject("before");
            RemoteViews first = before == null ? null : view.board(next, before, turn, false, null);
            boolean lives = WidgetKey.isEntry(slug) || WidgetBar.refreshes(next);
            store.write(id, slug, next, turn + 1, lives ? now : 0, by);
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
            // The key ended and asking without one failed too.
            if (state != null && WidgetKey.isEntry(slug) && !mark.equals(mark(app))) {
                state = null;
                store.write(id, slug, null, ++turn);
            }
            if (state != null && !acting && (entry || resized)) return;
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
        } finally {
            if (entry || chose) WidgetJob.plan(app);
        }
    }

    private static String other(JSONArray games, String slug) {
        for (int i = 0; i < games.length(); i++) {
            JSONObject g = games.optJSONObject(i);
            String s = g == null ? null : g.optString("slug");
            if (WidgetKey.isId(s) && !s.equals(slug)) return s;
        }
        return null;
    }

    /** Milliseconds until some widget is due a refresh, or -1 when none is. */
    static long due(Context app) {
        WidgetStore store = new WidgetStore(app);
        long now = System.currentTimeMillis(), soonest = -1;
        for (int id : store.ids()) {
            JSONObject kept = store.read(id);
            JSONObject state = kept.optJSONObject("state");
            if (!WidgetBar.refreshes(state)) continue;
            long every = Math.max(900, Math.min(86_400, state.optLong("refresh"))) * 1000;
            long left = Math.max(0, Math.min(every, kept.optLong("at") + every - now));
            if (soonest < 0 || left < soonest) soonest = left;
        }
        return soonest;
    }

    /** Widgets whose answers can change without a tap. */
    private static int[] living(Context app) {
        WidgetStore store = new WidgetStore(app);
        List<Integer> all = new ArrayList<>();
        for (int id : store.ids()) {
            JSONObject kept = store.read(id);
            if (WidgetKey.isEntry(kept.optString("slug")) || WidgetBar.refreshes(kept.optJSONObject("state")))
                all.add(id);
        }
        int[] ids = new int[all.size()];
        for (int i = 0; i < ids.length; i++) ids[i] = all.get(i);
        return ids;
    }

    /** From any thread: looks quietly for news in every widget that can have some. */
    static void refresh(Context context) {
        refresh(context.getApplicationContext(), REFRESH);
    }

    /** The same after the key changed. */
    static void rekeyed(Context context) {
        refresh(context.getApplicationContext(), REKEYED);
    }

    private static void refresh(Context app, String what) {
        MAIN.post(() -> {
            int[] ids = living(app);
            if (ids.length == 0) return;
            WidgetJob.run(app, () -> {}, done -> handle(app, what, new Intent(what), ids, done));
        });
    }

    /** The same inside a job. */
    static void refresh(Context app, Runnable done) {
        int[] ids = living(app);
        if (ids.length == 0) done.run();
        else handle(app, REFRESH, new Intent(REFRESH), ids, done);
    }

    /** Runs `work` in turn with the widgets' own. */
    static void later(Runnable work) {
        worker.execute(work);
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
