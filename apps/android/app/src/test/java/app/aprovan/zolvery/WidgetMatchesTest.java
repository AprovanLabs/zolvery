package app.aprovan.zolvery;

import static app.aprovan.zolvery.FakePlay.idle;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Application;
import android.app.Notification;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.TextView;
import androidx.browser.customtabs.CustomTabsCallback;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;
import org.robolectric.shadows.ShadowLog;
import org.robolectric.shadows.ShadowNetworkCapabilities;

/** Level 2 of the widget contract, over the examples in docs/widget-fixtures.json. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, qualifiers = "w360dp-h720dp-xxhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class WidgetMatchesTest {
    private static final String CODE = "ccccccccccccccccccccccccccccccccccccccccccc";
    private static final String OTHER = "ooooooooooooooooooooooooooooooooooooooooooo";

    private final Application app = RuntimeEnvironment.getApplication();
    private final List<View> drawn = new ArrayList<>();
    private final WidgetStore store = new WidgetStore(app);
    private JSONObject fixtures;
    private String key;
    private int id;
    private Server server;

    private final class Server extends WidgetApi {
        final List<String> calls = new ArrayList<>();
        final List<JSONObject> bodies = new ArrayList<>();
        final List<String> keys = new ArrayList<>();
        String shows = "turn";
        boolean same, dead, gone;
        IOException fail, once;

        Server() {
            super("http://unused");
        }

        @Override
        JSONObject call(String path, JSONObject body, String bearer) throws IOException {
            calls.add(path);
            // WidgetStageTest covers what every request says of the widget.
            if (body != null) body.remove("picker");
            bodies.add(body);
            keys.add(bearer);
            if (fail != null) throw fail;
            if (once != null) {
                IOException e = once;
                once = null;
                throw e;
            }
            try {
                if (path.equals(WidgetKey.CLAIM)) {
                    if (!CODE.equals(body.getString("code"))) throw new Refused(403, "Expired");
                    return copy(fixtures.getJSONObject("key").getJSONObject("answer"));
                }
                if (bearer != null && dead) throw new Refused(401, "Ended");
                if (body == null) {
                    JSONObject all = copy(fixtures.getJSONObject("catalog"));
                    if (bearer == null || gone) {
                        all.getJSONArray("games").remove(0);
                        all.getJSONArray("games").remove(0);
                    }
                    return all;
                }
                if (!path.contains("/_")) return state("plain");
                if (gone) throw new Refused(404, "Gone");
                if (bearer == null) return state("signedOut");
                if (same && body.has("token")) return copy(fixtures.getJSONObject("same"));
                return state(shows);
            } catch (JSONException e) {
                throw new IOException(e);
            }
        }
    }

    private static JSONObject copy(JSONObject o) throws JSONException {
        return new JSONObject(o.toString());
    }

    private JSONObject state(String name) throws JSONException {
        return copy(fixtures.getJSONObject("states").getJSONObject(name));
    }

    private static String read(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    @Before
    public void setUp() throws Exception {
        fixtures = new JSONObject(new String(
                Files.readAllBytes(new File("../../../docs/widget-fixtures.json").toPath()),
                StandardCharsets.UTF_8));
        key = fixtures.getJSONObject("key").getJSONObject("answer").getString("key");
        server = new Server();
        AgeSource.given = new FakePlay().mandatory(false);
        WidgetApi.given = server;
        GameWidget.worker = Runnable::run;
        WidgetJob.settleMs = 0;
        ShadowLog.clear();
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

    private void forget() {
        server.calls.clear();
        server.bodies.clear();
        server.keys.clear();
    }

    private void connect() throws JSONException {
        WidgetKey.keep(app, key, 4102444800000L);
    }

    private void receive(Intent i) {
        new GameWidget().onReceive(app, i);
        idle();
    }

    private void add() {
        receive(new Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, new int[] {id}));
    }

    private void start(String shows) throws JSONException {
        connect();
        server.shows = shows;
        add();
        forget();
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

    private void refresh() {
        GameWidget.refresh(app);
        idle();
    }

    /** Makes the kept answer too old to reuse. */
    private void age() throws JSONException {
        JSONObject k = store.read(id);
        store.write(id, k.getString("slug"), k.getJSONObject("state"), k.getInt("turn"),
                System.currentTimeMillis() - GameWidget.REUSE_MS - 1, k.optString("key"));
    }

    private View shown() {
        return drawn.get(drawn.size() - 1);
    }

    private static String status(View v) {
        TextView t = v.findViewById(R.id.widget_status);
        if (t.getVisibility() != View.VISIBLE) t = v.findViewById(R.id.widget_news);
        return t.getVisibility() == View.VISIBLE ? t.getText().toString() : null;
    }

    private static String spoken(View v) {
        String all = v.findViewById(R.id.widget_open).getContentDescription().toString();
        return all.substring(all.indexOf(". ") + 2, all.lastIndexOf(". Opens "));
    }

    private View cell(int i) {
        ViewGroup rows = shown().findViewById(R.id.widget_cells);
        return ((ViewGroup) rows.getChildAt(i / 3)).getChildAt(i % 3);
    }

    private void tap(View v) {
        assertTrue(v.performClick());
        deliver();
    }

    private Intent opened(View v) {
        assertTrue(v.performClick());
        return shadowOf(app).getNextStartedActivity();
    }

    private String sent() {
        return server.bodies.get(server.bodies.size() - 1).toString();
    }

    private String token() throws JSONException {
        return store.read(id).getJSONObject("state").getString("token");
    }

    private JobScheduler jobs() {
        return app.getSystemService(JobScheduler.class);
    }

    @Test
    public void drawsEveryExample() throws Exception {
        connect();
        String dir = System.getProperty("zolvery.shots", "");
        JSONObject states = fixtures.getJSONObject("states");
        for (Iterator<String> k = states.keys(); k.hasNext(); ) {
            String name = k.next();
            JSONObject s = state(name);
            View v = new WidgetView(app, id).board(s, s, 1, true, null).apply(app, new FrameLayout(app));
            JSONObject card = s.optJSONObject("card");
            if (card != null) {
                assertEquals(card.getString("title"), status(v));
                assertNull(v.findViewById(R.id.widget_cells));
                assertEquals(View.VISIBLE, v.findViewById(R.id.widget_switch).getVisibility());
            } else {
                assertEquals(s.getString("status"), spoken(v));
                JSONObject act = s.optJSONObject("action");
                View button = v.findViewById(R.id.widget_again);
                if (act != null) assertEquals(act.getString("label"), button.getContentDescription());
                else if (s.has("action")) assertEquals(View.INVISIBLE, button.getVisibility());
            }
            if (dir.isEmpty()) continue;
            v.measure(View.MeasureSpec.makeMeasureSpec(1020, View.MeasureSpec.EXACTLY),
                    View.MeasureSpec.makeMeasureSpec(1110, View.MeasureSpec.EXACTLY));
            v.layout(0, 0, 1020, 1110);
            Bitmap b = Bitmap.createBitmap(1020, 1110, Bitmap.Config.ARGB_8888);
            v.draw(new Canvas(b));
            new File(dir).mkdirs();
            try (FileOutputStream out = new FileOutputStream(new File(dir, "match-" + name + ".png"))) {
                b.compress(Bitmap.CompressFormat.PNG, 100, out);
            }
        }
    }

    private String bar(JSONObject s, boolean before) {
        WidgetBar b = new WidgetBar(app, s, s, before);
        return (b.strong ? "!" : "") + b.words;
    }

    @Test
    public void wordsTheBarForMatches() throws Exception {
        assertEquals("vs Sam", bar(state("turn"), false));
        assertEquals("vs Sam", bar(state("waiting"), false));
        assertEquals("!null", bar(state("waiting"), true));
        assertEquals("!Board updated", bar(state("stale"), false));
        assertEquals("!Sam won", bar(state("lost").put("note", "Three in a row"), false));
        JSONObject s = state("waiting");
        s.remove("up");
        assertEquals("vs Sam", bar(s, false));
        s.remove("title");
        assertEquals("Tic Tac Toe", bar(s, false));
        s.remove("refresh");
        assertEquals("Daily", bar(s.put("title", "Daily"), false));
    }

    @Test
    public void playsWithTheKey() throws Exception {
        connect();
        add();
        assertEquals("/api/widgets", server.calls.get(0));
        assertEquals("/api/widgets/_latest", server.calls.get(1));
        assertEquals(key, server.keys.get(0));
        assertEquals(key, server.keys.get(1));
        assertEquals("{}", sent());
        JSONObject kept = store.read(id);
        assertEquals(WidgetKey.digest(key), kept.getString("key"));
        assertFalse(kept.toString().contains(key));

        server.shows = "waiting";
        tap(cell(3));
        assertEquals(fixtures.getJSONObject("requests").getJSONObject("tap").toString(), sent());
        assertEquals("Waiting for Sam", spoken(shown()));
        assertEquals("https://zolvery.com/table/k3v9x2m7qa?turn=8f2c1a9b.4",
                opened(shown().findViewById(R.id.widget_open)).getDataString());
        tap(shown().findViewById(R.id.widget_again));
        assertEquals(fixtures.getJSONObject("requests").getJSONObject("action").toString(), sent());

        forget();
        receive(GameWidget.intent(app, GameWidget.CHOOSE, id).putExtra(GameWidget.SLUG, "tic-tac-toe"));
        assertNull(server.keys.get(0));
        assertNull(jobs().getPendingJob(WidgetJob.REFRESH));
    }

    @Test
    public void opensOnlyTheAppsPages() throws Exception {
        start("opens");
        assertEquals("https://zolvery.com/table/k3v9x2m7qa?turn=8f2c1a9b.3",
                opened(shown().findViewById(R.id.widget_cells)).getDataString());
        for (String path : new String[] {"/account", "//example.com/play/x", "/tablesx", "https://example.com/"}) {
            JSONObject s = state("empty");
            s.getJSONObject("game").put("path", path);
            View v = new WidgetView(app, id).board(s, s, 1, true, null).apply(app, new FrameLayout(app));
            assertNull(path, opened(v.findViewById(android.R.id.background)).getData());
        }
        JSONObject s = state("empty");
        View v = new WidgetView(app, id).board(s, s, 1, true, null).apply(app, new FrameLayout(app));
        assertEquals("https://zolvery.com/tables",
                opened(v.findViewById(android.R.id.background)).getDataString());
    }

    @Test
    public void refreshes() throws Exception {
        start("waiting");
        JobInfo job = jobs().getPendingJob(WidgetJob.REFRESH);
        assertTrue(job.getMinLatencyMillis() > 1_700_000 && job.getMinLatencyMillis() <= 1_800_000);
        assertNotNull(job.getRequiredNetwork());

        refresh();
        add();
        tap(cell0());
        assertTrue(server.calls.isEmpty());

        age();
        server.same = true;
        int turn = store.read(id).getInt("turn");
        refresh();
        assertEquals("{\"token\":\"fixture-wait\"}", sent());
        assertEquals("fixture-wait", token());
        assertEquals(turn, store.read(id).getInt("turn"));
        assertEquals("Waiting for Sam", spoken(shown()));

        age();
        server.same = false;
        server.shows = "unknown";
        tap(cell0());
        assertEquals("fixture-unknown", token());
        assertEquals(WidgetJob.SOONEST_MS, jobs().getPendingJob(WidgetJob.REFRESH).getMinLatencyMillis());

        age();
        server.shows = "turn";
        jobs().cancel(WidgetJob.REFRESH);
        WidgetJob service = Robolectric.buildService(WidgetJob.class).create().get();
        assertTrue(service.start(WidgetJob.REFRESH, null));
        idle();
        assertTrue(shadowOf(service).getIsJobFinished());
        assertEquals("fixture-turn", token());
        assertNotNull(jobs().getPendingJob(WidgetJob.REFRESH));

        receive(new Intent(AppWidgetManager.ACTION_APPWIDGET_DELETED)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id));
        assertNull(jobs().getPendingJob(WidgetJob.REFRESH));
    }

    private View cell0() {
        return shown().findViewById(R.id.widget_cells);
    }

    @Test
    public void refreshesOnANotificationAndOnLeavingTheApp() throws Exception {
        start("waiting");
        age();
        server.shows = "turn";
        DelegationService d = Robolectric.buildService(DelegationService.class).create().get();
        d.onNotifyNotificationWithChannel("t", 1, new Notification.Builder(app, "c").build(), "c");
        idle();
        assertEquals("fixture-turn", token());

        age();
        server.shows = "lost";
        new LauncherActivityTest.Launcher() {
            {
                attachBaseContext(app);
                getCustomTabsCallback().onNavigationEvent(CustomTabsCallback.TAB_HIDDEN, null);
            }
        };
        idle();
        assertEquals("Sam won", status(shown()));
    }

    @Test
    public void keepsATapMadeDuringARefresh() throws Exception {
        start("turn");
        age();
        server.same = true;
        List<Runnable> later = new ArrayList<>();
        GameWidget.worker = later::add;
        refresh();
        tap(cell(3));
        assertEquals(2, later.size());
        later.get(0).run();
        server.same = false;
        server.shows = "waiting";
        later.get(1).run();
        idle();
        assertEquals("fixture-wait", token());
    }

    @Test
    public void failsQuietlyInTheBackground() throws Exception {
        start("turn");
        age();
        server.fail = new SocketTimeoutException("slow");
        refresh();
        assertEquals(1, server.calls.size());
        assertEquals("Your turn against Sam", spoken(shown()));
        assertNull(jobs().getPendingJob(WidgetJob.LATER));
        assertTrue(jobs().getPendingJob(WidgetJob.REFRESH).getMinLatencyMillis() >= WidgetJob.SOONEST_MS);

        server.fail = new WidgetApi.Refused(503, "Busy");
        tap(cell(3));
        assertEquals("Try again soon", spoken(shown()));
    }

    @Test
    public void startsOverAfterARefusal() throws Exception {
        start("turn");
        age();
        server.once = new WidgetApi.Refused(422, "Bad");
        refresh();
        assertEquals(2, server.calls.size());
        assertEquals("{}", sent());

        age();
        server.gone = true;
        refresh();
        assertEquals("tic-tac-toe", store.read(id).getString("slug"));
        assertNull(jobs().getPendingJob(WidgetJob.REFRESH));
    }

    @Test
    public void dropsADeadKey() throws Exception {
        start("turn");
        server.dead = true;
        tap(cell(3));
        assertNull(WidgetKey.held(app));
        assertEquals("{}", sent());
        assertNull(server.keys.get(1));
        assertEquals("Play friends here", status(shown()));
        assertFalse(store.read(id).has("key"));
        for (ShadowLog.LogItem l : ShadowLog.getLogs()) assertFalse(l.msg != null && l.msg.contains(key));
    }

    @Test
    public void hidesABoardOnceItsKeyIsGone() throws Exception {
        start("turn");
        WidgetKey.keep(app, OTHER, 4102444800000L);
        server.fail = new WidgetApi.Refused(503, "Busy");
        refresh();
        assertEquals("{}", sent());
        assertEquals("Zolvery is busy", status(shown()));
        assertFalse(store.read(id).has("state"));

        server.fail = null;
        refresh();
        assertEquals(WidgetKey.digest(OTHER), store.read(id).getString("key"));
        WidgetKey.keep(app, OTHER, 1);
        assertNull(WidgetKey.held(app));
    }

    @Test
    public void leavesTheBoardBeBehindTheAgeCheck() throws Exception {
        start("turn");
        age();
        AgeSource.given = new FakePlay();
        WidgetGate.forget();
        int drawings = drawn.size();
        refresh();
        assertTrue(server.calls.isEmpty());
        assertEquals(drawings, drawn.size());

        WidgetKey.drop(app, key);
        refresh();
        assertTrue(server.calls.isEmpty());
        assertEquals("Tap to play", status(shown()));
    }

    private WidgetSetupActivity setup(Intent i) {
        assertEquals(WidgetSetupActivity.class.getName(), i.getComponent().getClassName());
        WidgetSetupActivity a = Robolectric.buildActivity(WidgetSetupActivity.class, i).setup().get();
        deliver();
        return a;
    }

    private static <T> T find(View v, Class<T> kind, String text) {
        if (kind.isInstance(v) && (text == null || text.contentEquals(((TextView) v).getText())))
            return kind.cast(v);
        if (v instanceof ViewGroup) {
            ViewGroup g = (ViewGroup) v;
            for (int i = 0; i < g.getChildCount(); i++) {
                T f = find(g.getChildAt(i), kind, text);
                if (f != null) return f;
            }
        }
        return null;
    }

    private static WebResourceRequest request(String method, String url) {
        return new WebResourceRequest() {
            public Uri getUrl() { return Uri.parse(url); }
            public boolean isForMainFrame() { return false; }
            public boolean isRedirect() { return false; }
            public boolean hasGesture() { return false; }
            public String getMethod() { return method; }
            public Map<String, String> getRequestHeaders() { return new HashMap<>(); }
        };
    }

    private WebView picker() {
        return find(setup(WidgetSetupActivity.intent(app, id, false)).getWindow().getDecorView(),
                WebView.class, null);
    }

    private static WebResourceResponse fetch(WebView w, String method, String url) {
        return shadowOf(w).getWebViewClient().shouldInterceptRequest(w, request(method, url));
    }

    @Test
    public void listsThePlayersGamesInThePicker() throws Exception {
        add();
        forget();
        WebView w = picker();
        // Without a key the list still comes at this widget's level.
        assertNotNull(fetch(w, "GET", "https://zolvery.com/api/widgets"));
        assertNull(server.keys.get(0));
        forget();
        connect();
        assertNull(fetch(w, "GET", "https://zolvery.com/api/widgets?x=1"));
        assertNull(fetch(w, "GET", "https://zolvery.com/api/widgets/_latest"));
        assertNull(fetch(w, "GET", "https://zolvery.com/api/games"));
        assertNull(fetch(w, "POST", "https://zolvery.com/api/widgets"));
        assertNull(fetch(w, "GET", "https://example.com/api/widgets"));
        assertNull(fetch(w, "GET", "https://zolvery.com:444/api/widgets"));
        assertTrue(server.calls.isEmpty());

        WebResourceResponse r = fetch(w, "GET", "https://zolvery.com/api/widgets");
        assertEquals("no-store", r.getResponseHeaders().get("Cache-Control"));
        String list = read(r.getData());
        assertTrue(list.contains("_table_k3v9x2m7qa"));
        assertFalse(list.contains(key));
        assertEquals(key, server.keys.get(0));

        server.fail = new WidgetApi.Refused(503, "Busy");
        assertNull(fetch(w, "GET", "https://zolvery.com/api/widgets"));
        server.fail = null;

        assertTrue(shadowOf(w).getWebViewClient().shouldOverrideUrlLoading(w, new WebResourceRequest() {
            public Uri getUrl() { return Uri.parse("https://zolvery.com/widget/pick/_table_k3v9x2m7qa"); }
            public boolean isForMainFrame() { return true; }
            public boolean isRedirect() { return false; }
            public boolean hasGesture() { return true; }
            public String getMethod() { return "GET"; }
            public Map<String, String> getRequestHeaders() { return new HashMap<>(); }
        }));
        deliver();
        assertEquals("_table_k3v9x2m7qa", store.read(id).getString("slug"));

        server.dead = true;
        list = read(fetch(picker(), "GET", "https://zolvery.com/api/widgets").getData());
        assertFalse(list.contains("_latest"));
        assertNull(WidgetKey.held(app));
        idle();
        assertEquals("Play friends here", status(shown()));
    }

    private static Uri call(String rest) {
        return Uri.parse("app.aprovan.zolvery://widget" + rest);
    }

    /** The challenge in the approval page just opened. */
    private String challenged() {
        Intent i = shadowOf(app).getNextStartedActivity();
        assertEquals(LauncherActivity.class.getName(), i.getComponent().getClassName());
        assertEquals("/widget/connect", i.getData().getPath());
        String c = i.getData().getQueryParameter("challenge");
        assertTrue(WidgetKey.isSecret(c));
        return c;
    }

    @Test
    public void pairsThroughTheBrowser() throws Exception {
        add();
        assertNull(WidgetKey.answer(app, call("/paired?code=" + CODE)));
        WebView w = picker();
        shadowOf(w).getWebViewClient()
                .doUpdateVisitedHistory(w, "https://zolvery.com/widget/pick/_latest", false);
        deliver();
        String first = challenged();

        assertTrue(WidgetKey.ends(app, call("/cancel")));
        assertNull(WidgetKey.answer(app, call("/cancel")));
        assertNull(WidgetKey.pending(app));
        assertEquals("tic-tac-toe", store.read(id).getString("slug"));

        setup(WidgetSetupActivity.pair(app, id, "_latest"));
        String challenge = challenged();
        assertNotEquals(first, challenge);
        assertNull(WidgetKey.answer(app, call("/paired?code=short")));
        assertFalse(WidgetKey.calls(Uri.parse("app.aprovan.zolvery://other/paired")));

        forget();
        assertTrue(setup(WidgetKey.answer(app, call("/paired?code=" + CODE))).isFinishing());
        assertEquals(WidgetKey.CLAIM, server.calls.get(0));
        assertNull(server.keys.get(0));
        assertEquals(challenge, WidgetKey.digest(server.bodies.get(0).getString("verifier")));
        assertEquals(key, WidgetKey.held(app));
        assertNull(WidgetKey.pending(app));
        assertEquals("Your turn against Sam", spoken(shown()));
        assertNull(WidgetKey.answer(app, call("/paired?code=" + CODE)));
    }

    @Test
    public void pairsFromTheAppAndFromACard() throws Exception {
        assertNull(WidgetKey.answer(app, call("/start?entry=chess")));
        setup(WidgetKey.answer(app, call("/start?entry=_latest")));
        challenged();
        assertFalse(WidgetKey.ends(app, call("/cancel")));

        View root = setup(WidgetKey.answer(app, call("/paired?code=" + OTHER)))
                .getWindow().getDecorView();
        assertNotNull(find(root, TextView.class, "Couldn't connect your widget"));
        assertNull(WidgetKey.held(app));
        find(root, TextView.class, "Try again").performClick();
        idle();
        challenged();
        assertTrue(setup(WidgetKey.answer(app, call("/paired?code=" + CODE))).isFinishing());
        assertEquals("_latest", store.read(id).getString("slug"));

        server.dead = true;
        age();
        refresh();
        assertTrue(setup(opened(shown().findViewById(android.R.id.background))).isFinishing());
        challenged();
        assertEquals(id, WidgetKey.pending(app).widget);
    }

    @Test
    public void keepsPairingBehindTheAgeCheck() {
        AgeSource.given = new FakePlay().range(0, 12);
        WidgetKey.begin(app, id, "_latest");
        setup(WidgetKey.answer(app, call("/paired?code=" + CODE)));
        assertTrue(server.calls.isEmpty());
    }

    /** The headers one request carries. */
    private String headers(String path, String bearer) throws Exception {
        try (ServerSocket socket = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))) {
            final StringBuilder got = new StringBuilder();
            Thread t = new Thread(() -> {
                try (Socket s = socket.accept()) {
                    BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream()));
                    for (String l; (l = in.readLine()) != null && !l.isEmpty(); ) got.append(l).append('\n');
                    s.getOutputStream().write(
                            "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}".getBytes());
                } catch (IOException e) {
                    got.append(e);
                }
            });
            t.start();
            new WidgetApi("http://127.0.0.1:" + socket.getLocalPort()).call(path, null, bearer);
            t.join();
            return got.toString().toLowerCase();
        }
    }

    @Test
    public void sendsItsLevelAndKey() throws Exception {
        String h = headers("/api/widgets", key);
        assertTrue(h.contains("x-zolvery-widget: 3"));
        assertTrue(h.contains("authorization: bearer " + key.toLowerCase()));
        h = headers(WidgetKey.CLAIM, null);
        assertFalse(h.contains("authorization"));
        assertFalse(h.contains("x-zolvery-widget"));
    }
}
