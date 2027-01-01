package app.aprovan.zolvery;

import static app.aprovan.zolvery.FakePlay.idle;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Application;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.TextView;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Assume;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;
import org.robolectric.shadows.ShadowSystemClock;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, qualifiers = "w360dp-h720dp-xxhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class GameWidgetTest {
    private int id;
    private FakePlay play = new FakePlay().mandatory(false);
    private final Application app = RuntimeEnvironment.getApplication();
    private final List<View> drawn = new ArrayList<>();
    private final Server server = new Server();

    /** A 3 by 2 board. Cell 0 holds a piece that moves to cell 1. */
    private static final class Server extends WidgetApi {
        final List<String> calls = new ArrayList<>();
        IOException fail;
        boolean over;
        int games;

        Server() {
            super("http://unused");
        }

        @Override
        JSONObject call(String path, JSONObject body) throws IOException {
            calls.add(path + (body == null ? "" : " " + body));
            if (fail != null) throw fail;
            try {
                if (body == null)
                    return new JSONObject().put("games", new JSONArray()
                            .put(game("first")).put(game("second")));
                String slug = path.substring(path.lastIndexOf('/') + 1);
                int cell = body.optInt("cell", -1);
                JSONObject s;
                if (!body.has("token")) s = picture("Your turn", false, 0).put("token", "t" + ++games);
                else if (cell == 0) s = picture("Choose where to move", true, 1).put("token", "held");
                else if (cell == 1) {
                    s = picture(over ? "You won!" : "Your turn", false, 0).put("token", "moved");
                    if (over) s.put("over", true).put("won", true).put("taps", new JSONArray());
                    s.put("before", picture("Computer is thinking…", false, -1)).put("wait", 900);
                } else s = picture("Your turn", false, 0).put("token", body.getString("token"));
                return s.put("game", game(slug));
            } catch (JSONException e) {
                throw new IOException(e);
            }
        }

        private static JSONObject game(String slug) throws JSONException {
            return new JSONObject().put("slug", slug).put("name", "Game " + slug)
                    .put("path", "/play/" + slug);
        }

        private static JSONObject picture(String status, boolean holding, int tap)
                throws JSONException {
            Bitmap b = Bitmap.createBitmap(300, 200, Bitmap.Config.ARGB_8888);
            b.eraseColor(0xFFCCCCCC);
            ByteArrayOutputStream png = new ByteArrayOutputStream();
            b.compress(Bitmap.CompressFormat.PNG, 100, png);
            JSONArray labels = new JSONArray();
            for (int i = 0; i < 6; i++) labels.put("Cell " + i);
            JSONArray taps = new JSONArray();
            if (tap >= 0) taps.put(tap);
            return new JSONObject()
                    .put("image", Base64.encodeToString(png.toByteArray(), Base64.NO_WRAP))
                    .put("rows", 2).put("cols", 3).put("taps", taps).put("holding", holding)
                    .put("labels", labels).put("status", status).put("over", false).put("won", false);
        }
    }

    @Before
    public void setUp() {
        AgeSource.given = play;
        WidgetApi.given = server;
        GameWidget.worker = Runnable::run;
        id = shadowOf(AppWidgetManager.getInstance(app))
                .createWidget(GameWidget.class, R.layout.widget_message);
        idle();
        WidgetGate.forget();
        server.calls.clear();
        new WidgetStore(app).drop(id);
        GameWidget.watching = (id, views) -> drawn.add(views.apply(app, new FrameLayout(app)));
    }

    @After
    public void tearDown() {
        AgeSource.given = null;
        WidgetApi.given = null;
        WidgetGate.forget();
        GameWidget.reset();
    }

    private void receive(Intent i) {
        new GameWidget().onReceive(app, i);
        idle();
    }

    private void add() {
        receive(new Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, new int[] {id}));
    }

    private View shown() {
        return drawn.get(drawn.size() - 1);
    }

    private static String status(View v) {
        return ((TextView) v.findViewById(R.id.widget_status)).getText().toString();
    }

    private View cell(int i) {
        ViewGroup rows = shown().findViewById(R.id.widget_cells);
        int cols = ((ViewGroup) rows.getChildAt(0)).getChildCount();
        return ((ViewGroup) rows.getChildAt(i / cols)).getChildAt(i % cols);
    }

    /** Taps a view and delivers what it broadcasts. */
    private void tap(View v) {
        assertTrue(v.performClick());
        deliver();
    }

    private void deliver() {
        List<Intent> sent = shadowOf(app).getBroadcastIntents();
        while (!sent.isEmpty()) {
            Intent i = sent.remove(0);
            if (i.getComponent() != null
                    && i.getComponent().getClassName().equals(GameWidget.class.getName())) receive(i);
        }
        idle();
    }

    private String lastCall() {
        return server.calls.get(server.calls.size() - 1);
    }

    @Test
    public void startsTheFirstGameAndPlaysIt() {
        add();
        assertEquals("Setting up the board…", status(drawn.get(0)));
        assertEquals("/api/widgets/first {}", lastCall());
        assertEquals("Your turn", status(shown()));
        assertEquals("Cell 4", cell(4).getContentDescription());
        assertFalse(cell(1).hasOnClickListeners());

        tap(cell(0));
        assertEquals("Choose where to move", status(shown()));
        assertTrue(cell(5).hasOnClickListeners());

        tap(cell(1));
        assertTrue(lastCall().contains("\"token\":\"held\""));
        assertEquals("Computer is thinking…", status(drawn.get(drawn.size() - 2)));
        assertEquals("Your turn", status(shown()));
    }

    @Test
    public void keepsTheGame() {
        add();
        int calls = server.calls.size();
        WidgetGate.forget();
        add();
        assertEquals(calls, server.calls.size());
        assertEquals("Your turn", status(shown()));
        tap(shown().findViewById(R.id.widget_again));
        assertEquals("/api/widgets/first {}", lastCall());
        receive(new Intent(AppWidgetManager.ACTION_APPWIDGET_DELETED)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id));
        assertEquals(0, new WidgetStore(app).read(id).length());
    }

    @Test
    public void dropsATapMeantForAnEarlierBoard() {
        add();
        View old = cell(0);
        tap(old);
        int calls = server.calls.size();
        tap(old);
        assertEquals(calls, server.calls.size());
    }

    @Test
    public void offersAnotherGameAtTheEnd() {
        server.over = true;
        add();
        tap(cell(0));
        tap(cell(1));
        assertEquals("You won!", status(shown()));
        assertEquals(View.GONE, shown().findViewById(R.id.widget_again).getVisibility());
        tap(shown().findViewById(R.id.widget_play_again));
        assertEquals("/api/widgets/first {}", lastCall());
    }

    @Test
    public void survivesALostConnection() {
        server.fail = new IOException("offline");
        add();
        assertEquals("Can't reach Zolvery", status(shown()));
        server.fail = null;
        tap(shown().findViewById(android.R.id.background));
        assertEquals("Your turn", status(shown()));

        server.fail = new WidgetApi.Refused(503, "Busy");
        tap(cell(0));
        assertEquals("Busy", status(shown()));
        server.fail = null;
        tap(cell(0));
        assertEquals("Choose where to move", status(shown()));
    }

    @Test
    public void opensTheGameThroughTheLauncher() {
        add();
        shown().findViewById(R.id.widget_open).performClick();
        Intent i = shadowOf(app).getNextStartedActivity();
        assertEquals(LauncherActivity.class.getName(), i.getComponent().getClassName());
        assertEquals("https://zolvery.com/play/first", i.getDataString());
    }

    private WidgetSetupActivity openSetup() {
        Intent i = shadowOf(app).getNextStartedActivity();
        assertEquals(WidgetSetupActivity.class.getName(), i.getComponent().getClassName());
        WidgetSetupActivity a = Robolectric.buildActivity(WidgetSetupActivity.class, i).setup().get();
        idle();
        deliver();
        return a;
    }

    @Test
    public void asksForTheAgeCheckWhereItApplies() {
        AgeSource.given = play = new FakePlay();
        WidgetGate.forget();
        add();
        assertEquals("Tap to play", status(shown()));
        assertTrue(server.calls.isEmpty());
        assertEquals(0, play.access);

        shown().findViewById(android.R.id.background).performClick();
        assertTrue(openSetup().isFinishing());
        assertEquals("Your turn", status(shown()));

        ShadowSystemClock.advanceBy(Duration.ofMillis(WidgetGate.LASTS_MS + 1));
        tap(cell(0));
        assertEquals("Tap to play", status(shown()));
    }

    @Test
    public void staysShutForYoungPlayers() {
        AgeSource.given = play = new FakePlay().range(0, 12);
        WidgetGate.forget();
        add();
        shown().findViewById(android.R.id.background).performClick();
        WidgetSetupActivity a = openSetup();
        assertNotNull(find(a.getWindow().getDecorView(), "Zolvery is for ages 13 and up"));
        assertTrue(server.calls.isEmpty());
        assertFalse(WidgetGate.open());
    }

    @Test
    public void switchesGames() {
        add();
        shown().findViewById(R.id.widget_switch).performClick();
        WidgetSetupActivity a = openSetup();
        find(a.getWindow().getDecorView(), "Game second").performClick();
        deliver();
        assertTrue(a.isFinishing());
        assertEquals("/api/widgets/second {}", lastCall());
    }

    private static View find(View v, String text) {
        if (v instanceof TextView && text.contentEquals(((TextView) v).getText())) return v;
        if (v instanceof ViewGroup) {
            ViewGroup g = (ViewGroup) v;
            for (int i = 0; i < g.getChildCount(); i++) {
                View f = find(g.getChildAt(i), text);
                if (f != null) return f;
            }
        }
        return null;
    }

    private static void lay(View v, int w, int h) {
        v.measure(
                View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY));
        v.layout(0, 0, w, h);
    }

    @Test
    public void laysTheCellsOverTheBoard() {
        add();
        for (int[] size : new int[][] {{1000, 1200}, {1200, 600}, {600, 600}}) {
            View v = shown();
            lay(v, size[0], size[1]);
            View board = v.findViewById(R.id.widget_board);
            View cells = v.findViewById(R.id.widget_cells);
            View foot = v.findViewById(R.id.widget_foot);
            View card = v.findViewById(android.R.id.background);
            assertEquals(1.5, (double) board.getWidth() / board.getHeight(), 0.02);
            assertEquals(board.getLeft(), cells.getLeft());
            assertEquals(board.getTop(), cells.getTop());
            assertEquals(board.getRight(), cells.getRight());
            assertEquals(board.getBottom(), cells.getBottom());
            assertEquals(board.getBottom(), foot.getTop());
            assertEquals(board.getWidth(), foot.getWidth());
            assertEquals(card.getHeight(), foot.getBottom());
            assertEquals(card.getWidth(), board.getWidth() + 2 * board.getLeft());
            assertTrue(card.getWidth() == size[0] || card.getHeight() == size[1]);
        }
    }

    private int shots;

    private void shoot(String dir, View v, String name) throws IOException {
        lay(v, 1020, 1110);
        Bitmap b = Bitmap.createBitmap(1020, 1110, Bitmap.Config.ARGB_8888);
        v.draw(new Canvas(b));
        new File(dir).mkdirs();
        try (FileOutputStream out = new FileOutputStream(new File(dir, name + ".png"))) {
            b.compress(Bitmap.CompressFormat.PNG, 100, out);
        }
    }

    /** Plays a real game when ANDROID_WIDGET_SERVER names a server. */
    @Test
    public void playsAgainstARealServer() throws Exception {
        String origin = System.getProperty("zolvery.server", "");
        String dir = System.getProperty("zolvery.shots", "");
        Assume.assumeFalse(origin.isEmpty());
        WidgetApi.given = new WidgetApi(origin);
        add();
        assertNull(shown().findViewById(R.id.widget_hint));
        WidgetStore store = new WidgetStore(app);
        StringBuilder log = new StringBuilder();
        int[][] plan = {{52, 36}, {62, 45}, {61, 34}, {51, 43}, {57, 42}, {60, 62}};
        for (int[] move : plan) {
            JSONArray taps = store.read(id).getJSONObject("state").getJSONArray("taps");
            if (taps.length() == 0) break;
            int from = has(taps, move[0]) ? move[0] : taps.getInt(taps.length() / 2);
            record(dir, log, from, () -> tap(cell(from)));
            JSONObject s = store.read(id).getJSONObject("state");
            if (!s.getBoolean("holding")) continue;
            JSONArray next = s.getJSONArray("taps");
            int to = from == move[0] && has(next, move[1]) ? move[1] : next.getInt(0);
            record(dir, log, to, () -> tap(cell(to)));
        }
        if (dir.isEmpty()) return;
        try (FileOutputStream out = new FileOutputStream(new File(dir, "widget.log"))) {
            out.write(log.toString().getBytes());
        }
        JSONArray games = WidgetApi.given.games();
        for (int i = 1; i < games.length(); i++) {
            String slug = games.getJSONObject(i).getString("slug");
            receive(GameWidget.intent(app, GameWidget.CHOOSE, id).putExtra(GameWidget.SLUG, slug));
            shoot(dir, shown(), "game-" + slug);
        }
        WidgetView view = new WidgetView(app, id);
        shoot(dir, view.locked().apply(app, new FrameLayout(app)), "locked");
        shoot(dir, view.failed("Can't reach Zolvery").apply(app, new FrameLayout(app)), "failed");
        JSONObject s = store.read(id).getJSONObject("state");
        s.put("over", true).put("won", true).put("status", "You won!").put("taps", new JSONArray());
        shoot(dir, view.board(s.getJSONObject("game"), s, 0, true, null)
                .apply(app, new FrameLayout(app)), "won");
        shown().findViewById(R.id.widget_switch).performClick();
        View root = openSetup().findViewById(android.R.id.content);
        lay(root, 1080, 2160);
        Bitmap b = Bitmap.createBitmap(1080, 2160, Bitmap.Config.ARGB_8888);
        root.draw(new Canvas(b));
        try (FileOutputStream out = new FileOutputStream(new File(dir, "choose.png"))) {
            b.compress(Bitmap.CompressFormat.PNG, 100, out);
        }
    }

    private static boolean has(JSONArray a, int n) {
        for (int i = 0; i < a.length(); i++) if (a.optInt(i) == n) return true;
        return false;
    }

    /** Logs each tap as `shot x y`, then each picture it led to as `shot`. */
    private void record(String dir, StringBuilder log, int at, Runnable run) throws IOException {
        if (dir.isEmpty()) {
            run.run();
            return;
        }
        View v = shown();
        if (shots == 0) {
            shoot(dir, v, "widget-" + shots++);
            log.append("0\n");
        }
        View c = cell(at);
        int x = c.getWidth() / 2, y = c.getHeight() / 2;
        for (View p = c; p != v; p = (View) p.getParent()) {
            x += p.getLeft();
            y += p.getTop();
        }
        log.append("tap ").append(x).append(' ').append(y).append('\n');
        int from = drawn.size();
        run.run();
        for (int i = from; i < drawn.size(); i++) {
            shoot(dir, drawn.get(i), "widget-" + shots);
            log.append(shots++).append('\n');
        }
    }
}
