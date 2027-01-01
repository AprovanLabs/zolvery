package app.aprovan.zolvery;

import static app.aprovan.zolvery.FakePlay.idle;
import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Activity;
import android.app.Application;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Rect;
import android.graphics.drawable.BitmapDrawable;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.os.Bundle;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.TextView;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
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
import org.robolectric.shadows.ShadowNetworkCapabilities;

/** Level 3 of the widget contract, over the examples in docs/widget-fixtures.json. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, qualifiers = "w360dp-h720dp-xxhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class WidgetStageTest {
    private final Application app = RuntimeEnvironment.getApplication();
    private final List<View> drawn = new ArrayList<>();
    private final WidgetStore store = new WidgetStore(app);
    private JSONObject fixtures;
    private JSONObject shows;
    private int id;
    private final List<String> calls = new ArrayList<>();
    private final List<JSONObject> bodies = new ArrayList<>();
    private IOException fail;
    private String gone;
    private FrameLayout host;

    @Before
    public void setUp() throws Exception {
        fixtures = new JSONObject(new String(
                Files.readAllBytes(new File("../../../docs/widget-fixtures.json").toPath()),
                StandardCharsets.UTF_8));
        shows = stage("hand");
        AgeSource.given = new FakePlay().mandatory(false);
        WidgetApi.given = new WidgetApi("http://unused") {
            @Override
            JSONObject call(String path, JSONObject body, String bearer) throws IOException {
                calls.add(path);
                bodies.add(body);
                if (fail != null) throw fail;
                try {
                    if (body == null) return copy(fixtures.getJSONObject("catalog"));
                    if (gone != null && path.endsWith("/" + gone)) throw new Refused(404, "Gone");
                    return copy(shows);
                } catch (JSONException e) {
                    throw new IOException(e);
                }
            }
        };
        GameWidget.worker = Runnable::run;
        WidgetJob.settleMs = 0;
        ConnectivityManager net = app.getSystemService(ConnectivityManager.class);
        NetworkCapabilities c = ShadowNetworkCapabilities.newInstance();
        shadowOf(c).addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        shadowOf(c).addCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
        shadowOf(net).setNetworkCapabilities(net.getActiveNetwork(), c);
        id = shadowOf(AppWidgetManager.getInstance(app))
                .createWidget(GameWidget.class, R.layout.widget_message);
        idle();
        WidgetGate.forget();
        store.drop(id);
        forget();
        GameWidget.watching = (id, views) -> drawn.add(views.apply(app, new FrameLayout(app)));
    }

    @After
    public void tearDown() {
        AgeSource.given = null;
        WidgetApi.given = null;
        WidgetGate.forget();
        GameWidget.reset();
    }

    private static JSONObject copy(JSONObject o) throws JSONException {
        return new JSONObject(o.toString());
    }

    private JSONObject stage(String name) throws JSONException {
        return copy(fixtures.getJSONObject("stages").getJSONObject(name));
    }

    private void forget() {
        calls.clear();
        bodies.clear();
    }

    private void receive(Intent i) {
        new GameWidget().onReceive(app, i);
        idle();
    }

    private void start(String name) throws JSONException {
        shows = stage(name);
        receive(GameWidget.intent(app, GameWidget.CHOOSE, id).putExtra(GameWidget.SLUG, "dice-table"));
    }

    private void resize(int w, int h) {
        Bundle o = new Bundle();
        o.putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, w);
        o.putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, w + 200);
        o.putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, h - 100);
        o.putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, h);
        AppWidgetManager m = AppWidgetManager.getInstance(app);
        m.updateAppWidgetOptions(id, o);
        new GameWidget().onAppWidgetOptionsChanged(app, m, id, o);
        idle();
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

    private View shown() {
        return drawn.get(drawn.size() - 1);
    }

    private JSONObject sent() {
        return bodies.get(bodies.size() - 1);
    }

    private View draw(JSONObject s, boolean live, WidgetBar.Trouble trouble) throws JSONException {
        return new WidgetView(app, id).board(s, s, 1, live, trouble).apply(app, new FrameLayout(app));
    }

    private static void spots(View v, List<View> out) {
        if (v.getId() == R.id.widget_spot) out.add(v);
        if (v instanceof ViewGroup)
            for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) spots(((ViewGroup) v).getChildAt(i), out);
    }

    private static List<View> spots(View v) {
        List<View> out = new ArrayList<>();
        spots(v, out);
        return out;
    }

    private static View spot(View v, String label) {
        for (View s : spots(v)) if (label.contentEquals(String.valueOf(s.getContentDescription()))) return s;
        throw new AssertionError("No spot " + label);
    }

    private void tap(String label) {
        assertTrue(spot(shown(), label).performClick());
        deliver();
    }

    private static void lay(View v, int w, int h) {
        v.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY));
        v.layout(0, 0, w, h);
    }

    private static Rect at(View v, View root) {
        Rect r = new Rect(0, 0, v.getWidth(), v.getHeight());
        for (View p = v; p != root; p = (View) p.getParent()) r.offset(p.getLeft(), p.getTop());
        return r;
    }

    /** Touches the stage at a point in its own units, as a finger would. */
    private void touch(View v, WidgetStage s, double x, double y) {
        // Only a view in a window clicks after a touch.
        if (!v.isAttachedToWindow()) {
            int w = v.getWidth(), h = v.getHeight();
            if (host == null) {
                host = new FrameLayout(app);
                Robolectric.buildActivity(Activity.class).setup().get().setContentView(host);
            }
            host.removeAllViews();
            host.addView(v, new FrameLayout.LayoutParams(w, h));
            lay(host, w, h);
        }
        Rect b = at(v.findViewById(R.id.widget_board), v);
        float px = (float) (b.left + x / s.w * b.width()), py = (float) (b.top + y / s.h * b.height());
        for (int a : new int[] {MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP}) {
            MotionEvent e = MotionEvent.obtain(0, 10, a, px, py, 0);
            v.dispatchTouchEvent(e);
            e.recycle();
        }
        idle();
    }

    private Intent broadcast() {
        List<Intent> sent = shadowOf(app).getBroadcastIntents();
        return sent.isEmpty() ? null : sent.remove(sent.size() - 1);
    }

    /** Checks that every spot lies where it should and that a touch on it reaches the topmost. */
    private void aligned(JSONObject state, int w, int h) throws JSONException {
        View v = draw(state, true, null);
        lay(v, w, h);
        WidgetStage s = WidgetStage.of(state);
        Rect b = at(v.findViewById(R.id.widget_board), v);
        assertEquals(s.w / s.h, (double) b.width() / b.height(), 0.02);
        assertEquals(s.spots.size(), spots(v).size());
        double slack = Math.max(6, b.width() / 100.0);
        for (int i = 0; i < s.spots.size(); i++) {
            WidgetStage.Spot one = s.spots.get(i);
            if (one.does == WidgetStage.NOTHING) continue;
            WidgetStage.Spot top = one;
            double x = (one.left + one.right) / 2, y = (one.top + one.bottom) / 2;
            for (int j = i + 1; j < s.spots.size(); j++) {
                WidgetStage.Spot o = s.spots.get(j);
                if (o.does != WidgetStage.NOTHING && x >= o.left && x < o.right && y >= o.top && y < o.bottom)
                    top = o;
            }
            if (top == one && !one.label.isEmpty() && unique(s, one.label)) {
                Rect r = at(spot(v, one.label), v);
                assertEquals(one.label, b.left + x / s.w * b.width(), r.exactCenterX(),
                        slack + (one.right - one.left) / s.w * b.width() / 2);
                assertEquals(one.label, b.top + y / s.h * b.height(), r.exactCenterY(),
                        slack + (one.bottom - one.top) / s.h * b.height() / 2);
            }
            if (top.does != WidgetStage.CELL) continue;
            shadowOf(app).clearBroadcastIntents();
            touch(v, s, x, y);
            Intent got = broadcast();
            assertNotNull(one.label, got);
            assertEquals(one.label, top.cell, got.getIntExtra(GameWidget.CELL, -1));
        }
    }

    private static boolean unique(WidgetStage s, String label) {
        int n = 0;
        for (WidgetStage.Spot o : s.spots) if (o.label.equals(label)) n++;
        return n == 1;
    }

    @Test
    public void laysSpotsOverThePictureAtAnySize() throws Exception {
        resize(340, 340);
        for (String name : new String[] {"wide", "tall", "hand", "many"}) {
            aligned(stage(name), 1020, 1110);
            aligned(stage(name), 760, 700);
            aligned(stage(name), 1500, 900);
        }
        JSONObject s = stage("many");
        View v = draw(s, true, null);
        lay(v, 1020, 1020);
        Rect b = at(v.findViewById(R.id.widget_board), v), last = at(spot(v, "99"), v);
        assertEquals(b.right, last.right, 6);
        assertEquals(b.bottom, last.bottom, 6);
        assertEquals(b.left + b.width() * 0.9, last.left, 6);
        assertEquals(b.top + b.height() * 0.9, last.top, 6);
    }

    @Test
    public void keepsLaterSpotsOnTop() throws Exception {
        JSONObject s = stage("many");
        s.getJSONObject("stage").put("spots", new JSONArray("["
                + "{r:[0,0,200,200],cell:1,label:'a'},"
                + "{r:[150,150,100,100],cell:2,label:'b'},"
                + "{r:[220,220,80,80],cell:3,label:'c'},"
                + "{r:[0,0,300,300],label:'over all'}]"));
        View v = draw(s, true, null);
        lay(v, 900, 900);
        WidgetStage st = WidgetStage.of(s);
        double[][] points = {{50, 50, 1}, {175, 175, 2}, {235, 235, 3}, {280, 280, 3}};
        for (double[] p : points) {
            touch(v, st, p[0], p[1]);
            assertEquals((int) p[2], broadcast().getIntExtra(GameWidget.CELL, -1));
        }
    }

    @Test
    public void sendsWhatEachSpotDoes() throws Exception {
        start("hand");
        assertEquals("{\"picker\":true}", sent().toString());
        assertNull(shown().findViewById(R.id.widget_foot));
        assertFalse(spot(shown(), "Which card leads?").hasOnClickListeners());

        tap("Q");
        assertEquals(102, sent().getInt("cell"));
        assertEquals("fixture-hand", sent().getString("token"));
        assertTrue(sent().getBoolean("picker"));
        tap("Pass");
        assertEquals("pass", sent().getString("action"));
        tap("New");
        assertEquals("{\"picker\":true}", sent().toString());

        spot(shown(), "Dice Table").performClick();
        assertEquals("https://zolvery.com/play/dice-table?from=widget&hand=1",
                shadowOf(app).getNextStartedActivity().getDataString());
        spot(shown(), "Games").performClick();
        assertEquals(WidgetSetupActivity.class.getName(),
                shadowOf(app).getNextStartedActivity().getComponent().getClassName());

        forget();
        receive(GameWidget.intent(app, GameWidget.ACT, id)
                .putExtra(GameWidget.TURN, store.read(id).getInt("turn")).putExtra(GameWidget.SPOT, "other"));
        assertTrue(calls.isEmpty());
    }

    @Test
    public void keepsTheBarBesideAStage() throws Exception {
        start("wide");
        assertEquals("Round 3", ((TextView) shown().findViewById(R.id.widget_status)).getText().toString());
        tap("Bank");
        assertEquals(40, sent().getInt("cell"));
        // A touch on a spot that only speaks goes through to the stage.
        lay(shown(), 1020, 800);
        touch(shown(), WidgetStage.of(shows), 100, 20);
        deliver();
        assertEquals(999, sent().getInt("cell"));
        shown().findViewById(R.id.widget_again).performClick();
        deliver();
        assertEquals("pass", sent().getString("action"));

        JSONObject over = stage("wide").put("over", true).put("result", "You banked 40");
        assertEquals("You banked 40", new WidgetBar(app, over, over, false).words);
    }

    @Test
    public void turnsSpotsOff() throws Exception {
        View before = draw(stage("wide"), false, null);
        assertTrue(spots(before).isEmpty());
        before.findViewById(R.id.widget_cells).performClick();
        assertNull(broadcast());
        View opens = draw(stage("hand").put("opens", true), true, null);
        assertTrue(spots(opens).isEmpty());
        opens.findViewById(R.id.widget_cells).performClick();
        assertEquals("https://zolvery.com/play/dice-table",
                shadowOf(app).getNextStartedActivity().getDataString());
    }

    private Bitmap art(JSONObject s) throws JSONException {
        ImageView v = draw(s, true, null).findViewById(R.id.widget_board);
        return ((BitmapDrawable) v.getDrawable()).getBitmap();
    }

    @Test
    public void framesAllButBareStages() throws Exception {
        JSONObject s = stage("many");
        assertEquals(0, art(s).getPixel(0, 0));
        s.getJSONObject("stage").put("bare", true).put("w", 600);
        Bitmap bare = art(s);
        assertEquals(2 * bare.getHeight(), bare.getWidth());
        assertEquals(0xFF, bare.getPixel(bare.getWidth() - 1, bare.getHeight() - 1) >>> 24);
    }

    @Test
    public void fallsBackFromWhatItCantRead() throws Exception {
        View grid = draw(stage("malformed"), true, null);
        assertTrue(spots(grid).isEmpty());
        assertEquals(3, ((ViewGroup) grid.findViewById(R.id.widget_cells)).getChildCount());

        View odd = draw(stage("oddSpots"), true, null);
        assertEquals(3, spots(odd).size());
        assertTrue(spot(odd, "Roll").hasOnClickListeners());
        assertFalse(spot(odd, "Elsewhere").hasOnClickListeners());
        assertFalse(spot(odd, "Swipe").hasOnClickListeners());

        for (String bad : new String[] {"{w:500,h:100,spots:[]}", "{w:20000,h:10000,spots:[]}", "{w:10,h:10}"})
            assertNull(bad, WidgetStage.of(new JSONObject().put("stage", new JSONObject(bad))));
        WidgetStage s = WidgetStage.of(new JSONObject("{stage:{w:100,h:100,idle:'x',bare:1,spots:["
                + "{r:[-10,90,50,50],cell:9999},{r:[200,0,10,10],cell:1},{r:[0,0,10,10],cell:1.5},"
                + "{r:[0,0,10,10],again:'yes'},{r:[0,0,10,10],action:'No!',label:'x'}]}}"));
        assertEquals(-1, s.idle);
        assertFalse(s.bare);
        assertEquals(2, s.spots.size());
        assertEquals(0, s.spots.get(0).left, 0);
        assertEquals(100, s.spots.get(0).bottom, 0);
        assertEquals(WidgetStage.NOTHING, s.spots.get(1).does);
    }

    @Test
    public void saysWhatWentWrongOverTheStage() throws Exception {
        start("hand");
        assertEquals(View.GONE, shown().findViewById(R.id.widget_trouble).getVisibility());
        fail = new WidgetApi.Refused(503, "Busy");
        tap("A");
        View said = shown().findViewById(R.id.widget_trouble);
        assertEquals(View.VISIBLE, said.getVisibility());
        assertEquals("Zolvery is busy", said.getContentDescription());
        fail = new WidgetApi.Refused(422, "Broken");
        tap("A");
        assertTrue(spots(shown()).isEmpty());
        fail = null;
        lay(shown(), 900, 900);
        touch(shown(), WidgetStage.of(shows), 160, 300);
        deliver();
        assertEquals("{\"picker\":true}", sent().toString());
        assertFalse(spots(shown()).isEmpty());
    }

    @Test
    public void asksForRoomGamesFit() throws Exception {
        assertNull(WidgetStage.room(0, 300));
        assertArrayEquals(new int[] {320, 340}, WidgetStage.room(230, 180));
        assertArrayEquals(new int[] {320, 440}, WidgetStage.room(290, 400));
        assertArrayEquals(new int[] {320, 640}, WidgetStage.room(200, 600));
        assertArrayEquals(new int[] {480, 512}, WidgetStage.room(900, 700));

        resize(310, 420);
        start("hand");
        assertEquals("[320,440]", sent().getJSONArray("room").toString());
        assertEquals("[320,440]", store.read(id).getJSONArray("room").toString());
        forget();
        resize(310, 421);
        assertTrue(calls.isEmpty());

        // A failed look after resizing leaves the stage be, and taps keep its room.
        fail = new WidgetApi.Refused(503, "Busy");
        resize(310, 520);
        assertEquals(1, calls.size());
        assertEquals(View.GONE, shown().findViewById(R.id.widget_trouble).getVisibility());
        fail = null;
        tap("A");
        assertEquals("[320,440]", sent().getJSONArray("room").toString());
        resize(310, 520);
        assertEquals("fixture-hand", sent().getString("token"));
        assertFalse(sent().has("cell"));
        assertEquals("[320,540]", sent().getJSONArray("room").toString());
    }

    @Test
    public void movesOnFromAGameNoLongerOffered() throws Exception {
        start("hand");
        gone = "dice-table";
        shows = copy(fixtures.getJSONObject("states").getJSONObject("plain"));
        tap("A");
        assertFalse(store.read(id).getString("slug").equals("dice-table"));
        assertNotNull(shown().findViewById(R.id.widget_foot));
    }

    /** Lays out real stages when ANDROID_WIDGET_SERVER names a server with mini mode on. */
    @Test
    public void laysOutRealGames() throws Exception {
        String origin = System.getProperty("zolvery.server", "");
        String dir = System.getProperty("zolvery.shots", "");
        Assume.assumeFalse(origin.isEmpty());
        WidgetApi api = new WidgetApi(origin);
        api.room = WidgetStage.room(320, 400);
        resize(340, 420);
        JSONArray games = api.games();
        // The server limits how many games one address starts in a minute.
        for (int i = 0; i < Math.min(20, games.length()); i++) {
            String slug = games.getJSONObject(i).getString("slug");
            JSONObject s = api.play(slug, null, -1, null, false);
            if (WidgetStage.of(s) == null) continue;
            aligned(s, 1020, 1260);
            if (dir.isEmpty()) continue;
            new File(dir).mkdirs();
            for (WidgetBar.Trouble t : new WidgetBar.Trouble[] {null, WidgetBar.Trouble.OFFLINE}) {
                if (t != null && i > 2) continue;
                View v = draw(s, true, t);
                lay(v, 1020, 1260);
                Bitmap b = Bitmap.createBitmap(1020, 1260, Bitmap.Config.ARGB_8888);
                v.draw(new Canvas(b));
                try (FileOutputStream out = new FileOutputStream(
                        new File(dir, "stage-" + slug + (t == null ? "" : "-offline") + ".png"))) {
                    b.compress(Bitmap.CompressFormat.PNG, 100, out);
                }
            }
        }
    }
}
