package app.aprovan.zolvery;

import static app.aprovan.zolvery.FakePlay.idle;
import static app.aprovan.zolvery.FakePlay.pass;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Application;
import android.app.ActivityManager;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.net.NetworkCapabilities;
import android.net.NetworkInfo;
import org.robolectric.shadows.ShadowNetworkInfo;
import android.os.PowerManager;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import org.robolectric.shadows.ShadowLog;
import org.robolectric.shadows.ShadowNetwork;
import org.robolectric.shadows.ShadowNetworkCapabilities;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.os.Bundle;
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
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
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
        /** Fails only the next call. */
        IOException once;
        Runnable meanwhile;
        boolean over;
        int games;
        boolean empty;
        JSONObject extra;

        Server() {
            super("http://unused");
        }

        @Override
        JSONObject call(String path, JSONObject body, String bearer) throws IOException {
            // WidgetStageTest covers what every request says of the widget.
            if (body != null) body.remove("picker");
            calls.add(path + (body == null ? "" : " " + body));
            if (fail != null) throw fail;
            if (once != null) {
                IOException e = once;
                once = null;
                if (meanwhile != null) meanwhile.run();
                throw e;
            }
            try {
                if (body == null && empty) return new JSONObject().put("games", new JSONArray());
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
                if (extra != null)
                    for (Iterator<String> k = extra.keys(); k.hasNext(); ) {
                        String key = k.next();
                        s.put(key, extra.get(key));
                    }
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
        WidgetJob.settleMs = 0;
        ShadowLog.clear();
        connect(app.getSystemService(ConnectivityManager.class).getActiveNetwork());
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

    private JobScheduler jobs() {
        return app.getSystemService(JobScheduler.class);
    }

    private void connect(Network n) {
        NetworkCapabilities c = ShadowNetworkCapabilities.newInstance();
        shadowOf(c).addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        shadowOf(c).addCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
        shadowOf(app.getSystemService(ConnectivityManager.class)).setNetworkCapabilities(n, c);
    }

    private void disconnect() {
        ConnectivityManager net = app.getSystemService(ConnectivityManager.class);
        shadowOf(net).setDefaultNetworkActive(false);
        shadowOf(net).setActiveNetworkInfo(null);
        shadowOf(net).clearAllNetworks();
    }

    private void add() {
        receive(new Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, new int[] {id}));
    }

    private View shown() {
        return drawn.get(drawn.size() - 1);
    }

    /** The words printed. */
    private static String status(View v) {
        TextView t = v.findViewById(R.id.widget_status);
        if (t.getVisibility() != View.VISIBLE) t = v.findViewById(R.id.widget_news);
        return t.getVisibility() == View.VISIBLE ? t.getText().toString() : null;
    }

    /** What a screen reader says for the bar. */
    private static String spoken(View v) {
        String all = v.findViewById(R.id.widget_open).getContentDescription().toString();
        return all.substring(all.indexOf(". ") + 2, all.lastIndexOf(". Opens "));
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
        assertEquals("Your turn", spoken(shown()));
        assertEquals("Game first", status(shown()));
        assertEquals("Cell 4", cell(4).getContentDescription());
        assertFalse(cell(1).hasOnClickListeners());

        tap(cell(0));
        assertEquals("Choose where to move", spoken(shown()));
        assertTrue(cell(5).hasOnClickListeners());

        tap(cell(1));
        assertTrue(lastCall().contains("\"token\":\"held\""));
        View thinking = drawn.get(drawn.size() - 2);
        assertEquals("Computer is thinking…", spoken(thinking));
        assertNull(status(thinking));
        assertEquals(View.VISIBLE, thinking.findViewById(R.id.widget_sign).getVisibility());
        assertEquals("Your turn", spoken(shown()));
    }

    @Test
    public void keepsTheGame() {
        add();
        int calls = server.calls.size();
        WidgetGate.forget();
        add();
        assertEquals(calls, server.calls.size());
        assertEquals("Your turn", spoken(shown()));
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
        assertEquals("You won!", spoken(shown()));
        assertEquals("You won", status(shown()));
        View again = shown().findViewById(R.id.widget_again);
        assertEquals("Play again", again.getContentDescription());
        tap(again);
        assertEquals("/api/widgets/first {}", lastCall());
    }

    @Test
    public void survivesALostConnection() {
        server.fail = new IOException("offline");
        add();
        assertEquals("Can't reach Zolvery", status(shown()));
        server.fail = null;
        tap(shown().findViewById(android.R.id.background));
        assertEquals("Your turn", spoken(shown()));

        server.fail = new WidgetApi.Refused(503, "Busy");
        tap(cell(0));
        assertEquals("Try again soon", spoken(shown()));
        server.fail = new WidgetApi.Refused(422, "Broken");
        tap(cell(0));
        assertEquals("Game stopped", spoken(shown()));
        disconnect();
        server.fail = new IOException("offline");
        int calls = server.calls.size();
        tap(cell(0));
        assertEquals("Offline", spoken(shown()));
        assertEquals(calls + 1, server.calls.size());
        server.fail = null;
        tap(cell(0));
        assertEquals("Choose where to move", spoken(shown()));
    }

    @Test
    public void triesOnceMoreAfterAPassingFailure() {
        server.once = new SocketTimeoutException("slow");
        add();
        assertEquals("Your turn", spoken(shown()));
        assertEquals(3, server.calls.size());

        server.once = new WidgetApi.Refused(502, "");
        tap(cell(0));
        assertEquals("Choose where to move", spoken(shown()));
        assertEquals(server.calls.get(3), server.calls.get(4));

        server.fail = new SocketTimeoutException("slow");
        tap(cell(1));
        assertEquals(7, server.calls.size());
        assertEquals("Can't connect", spoken(shown()));

        server.fail = new WidgetApi.Refused(503, "Busy");
        tap(cell(1));
        assertEquals(8, server.calls.size());

        server.fail = new IOException(new JSONException("secret token"));
        tap(cell(1));
        assertEquals(9, server.calls.size());
        assertNull(jobs().getPendingJob(WidgetJob.LATER));

        StringBuilder log = new StringBuilder();
        for (ShadowLog.LogItem i : ShadowLog.getLogsForTag(WidgetFailure.TAG)) log.append(i.msg).append('\n');
        assertTrue(log.toString().contains("TAP first failed after"));
        assertTrue(log.toString().contains("java.net.SocketTimeoutException: slow"));
        assertTrue(log.toString().contains("HTTP 503"));
        assertFalse(log.toString().contains("secret token"));
    }

    private static NetworkInfo mobile() {
        return ShadowNetworkInfo.newInstance(
                NetworkInfo.DetailedState.CONNECTED, ConnectivityManager.TYPE_MOBILE, 0, true, true);
    }

    /** The phone is online, Android keeps the network from the app, and no expedited job is left. */
    private void withhold() {
        disconnect();
        Network n = ShadowNetwork.newInstance(7);
        shadowOf(app.getSystemService(ConnectivityManager.class)).addNetwork(n, mobile());
        connect(n);
        shadowOf(jobs()).failExpeditedJob(true);
        server.fail = new UnknownHostException("zolvery.com");
    }

    private WidgetJob giveBack() {
        ConnectivityManager net = app.getSystemService(ConnectivityManager.class);
        shadowOf(net).setActiveNetworkInfo(mobile());
        shadowOf(net).setDefaultNetworkActive(true);
        connect(net.getActiveNetwork());
        shadowOf(jobs()).failExpeditedJob(false);
        server.fail = null;
        return resume();
    }

    private WidgetJob resume() {
        assertNotNull(jobs().getPendingJob(WidgetJob.LATER));
        jobs().cancel(WidgetJob.LATER);
        WidgetJob service = Robolectric.buildService(WidgetJob.class).create().get();
        assertTrue(service.start(WidgetJob.LATER, null));
        idle();
        assertTrue(shadowOf(service).getIsJobFinished());
        return service;
    }

    private String hint() {
        return ((TextView) shown().findViewById(R.id.widget_hint)).getText().toString();
    }

    @Test
    public void saysWhatKeepsTheNetworkFromTheApp() {
        withhold();
        add();
        assertEquals("Can't reach Zolvery", status(shown()));
        assertFalse(WidgetJob.awaited(app).isEmpty());

        shadowOf(app.getSystemService(PowerManager.class)).setIsPowerSaveMode(true);
        add();
        assertEquals("Battery Saver is on", status(shown()));
        assertEquals("Turn it off to play", hint());

        shadowOf(app.getSystemService(ActivityManager.class)).setBackgroundRestricted(true);
        add();
        assertEquals("Battery use is restricted", status(shown()));

        shadowOf(app.getSystemService(ConnectivityManager.class))
                .setRestrictBackgroundStatus(ConnectivityManager.RESTRICT_BACKGROUND_STATUS_ENABLED);
        add();
        assertEquals("Data Saver is on", status(shown()));
    }

    @Test
    public void comesBackByItself() {
        withhold();
        shadowOf(app.getSystemService(PowerManager.class)).setIsPowerSaveMode(true);
        add();
        JobInfo later = jobs().getPendingJob(WidgetJob.LATER);
        assertFalse(later.isExpedited());
        assertNotNull(later.getRequiredNetwork());

        // Too soon: it keeps waiting.
        assertTrue(shadowOf(resume()).getIsRescheduleNeeded());
        assertEquals("Battery Saver is on", status(shown()));
        WidgetJob.await(app, id, true);

        assertFalse(shadowOf(giveBack()).getIsRescheduleNeeded());
        assertEquals("Your turn", spoken(shown()));
        assertTrue(WidgetJob.awaited(app).isEmpty());

        withhold();
        tap(cell(0));
        assertEquals("Battery Saver", spoken(shown()));
        int calls = server.calls.size();
        giveBack();
        assertEquals("Your turn", spoken(shown()));
        assertEquals(calls, server.calls.size());

        withhold();
        tap(cell(0));
        receive(new Intent(AppWidgetManager.ACTION_APPWIDGET_DELETED)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id));
        assertTrue(WidgetJob.awaited(app).isEmpty());
    }

    @Test
    public void holdsAnExpeditedJobWhileWorking() {
        List<Runnable> later = new ArrayList<>();
        GameWidget.worker = later::add;
        receive(GameWidget.intent(app, GameWidget.SHOW, id));
        JobInfo job = jobs().getPendingJob(WidgetJob.NOW);
        assertTrue(job.isExpedited());
        assertNotNull(job.getRequiredNetwork());
        assertEquals(1, later.size());

        WidgetJob service = Robolectric.buildService(WidgetJob.class).create().get();
        assertTrue(service.start(WidgetJob.NOW, null));
        assertTrue(WidgetJob.running());
        assertTrue(WidgetJob.joined(false));
        assertFalse(WidgetJob.joined(true));
        later.remove(0).run();
        idle();
        assertTrue(shadowOf(service).getIsJobFinished());
        assertFalse(shadowOf(service).getIsRescheduleNeeded());
        assertFalse(WidgetJob.running());
        assertEquals("Your turn", spoken(shown()));
    }

    @Test
    public void dropsAJobThatComesTooLate() {
        add();
        assertEquals("Your turn", spoken(shown()));
        assertNull(jobs().getPendingJob(WidgetJob.NOW));
        assertFalse(Robolectric.buildService(WidgetJob.class).create().get().start(WidgetJob.NOW, null));
        assertFalse(WidgetJob.joined(false));
    }

    @Test
    public void triesAgainOnceTheJobOpensTheNetwork() {
        withhold();
        shadowOf(jobs()).failExpeditedJob(false);
        server.once = server.fail;
        server.fail = null;
        server.meanwhile = () -> {
            shadowOf(app.getSystemService(ConnectivityManager.class)).setActiveNetworkInfo(mobile());
            shadowOf(app.getSystemService(ConnectivityManager.class)).setDefaultNetworkActive(true);
            assertTrue(Robolectric.buildService(WidgetJob.class).create().get().start(WidgetJob.NOW, null));
        };
        add();
        assertEquals("Your turn", spoken(shown()));
        assertEquals(3, server.calls.size());
        assertFalse(WidgetJob.running());
    }

    @Test
    public void givesTheNetworkAMomentToOpen() {
        withhold();
        WidgetJob.settleMs = 5_000;
        ConnectivityManager net = app.getSystemService(ConnectivityManager.class);
        new Thread(() -> {
            try {
                Thread.sleep(250);
            } catch (InterruptedException e) {
                return;
            }
            shadowOf(net).setActiveNetworkInfo(mobile());
            shadowOf(net).setDefaultNetworkActive(true);
        }).start();
        assertTrue(WidgetFailure.opens(app));
    }

    @Test
    public void opensZolveryWhenNoGameIsOffered() {
        server.empty = true;
        add();
        assertEquals("No games right now", status(shown()));
        shown().findViewById(android.R.id.background).performClick();
        Intent i = shadowOf(app).getNextStartedActivity();
        assertEquals(LauncherActivity.class.getName(), i.getComponent().getClassName());
    }

    private static JSONObject state(String json) throws JSONException {
        return new JSONObject(json).put("game", new JSONObject().put("name", "Chess"));
    }

    private String bar(String json) throws JSONException {
        JSONObject s = state(json);
        WidgetBar b = new WidgetBar(app, s, s, false);
        String[] looks = {"active", "waiting", "plain"};
        return looks[b.me.look] + " " + (b.them == null ? "-" : looks[b.them.look]) + " " + b.words;
    }

    private String newer(String json) throws JSONException {
        return bar("{pieces:['a','b'],taps:[0]," + json + "}");
    }

    @Test
    public void readsTheBarFromTheServersFields() throws JSONException {
        assertEquals("active waiting Chess", newer("up:0"));
        assertEquals("active waiting Check!", newer("up:0,note:'Check!'"));
        assertEquals("waiting active null", newer("up:1"));
        assertEquals("waiting waiting No moves left", newer("over:false"));
        assertEquals("active waiting You won", newer("over:true,winner:0"));
        assertEquals("waiting active Computer won", newer("over:true,winner:1"));
        assertEquals("plain plain Draw", newer("over:true"));
        assertEquals("plain plain You lost together", newer("over:true,note:'You lost together'"));
        assertEquals("active - Chess", bar("{pieces:['a'],up:0}"));

        JSONObject s = state("{pieces:['a','b','c'],up:2,scores:[3,4,5]}");
        WidgetBar b = new WidgetBar(app, s, s, false);
        assertTrue(b.scored);
        assertEquals("3", b.me.score);
        assertEquals("c", b.them.piece);
        assertEquals("5", b.them.score);
    }

    @Test
    public void readsTheBarFromOlderAnswers() throws JSONException {
        assertEquals("active waiting Chess", bar("{taps:[0],status:'Your turn'}"));
        assertEquals("active waiting Check!", bar("{taps:[0],status:'Check!'}"));
        assertEquals("active waiting 2 to 2", bar("{taps:[0],status:'Your turn · 2 to 2'}"));
        assertEquals("waiting waiting No moves left", bar("{taps:[],status:'No moves left'}"));
        assertEquals("active waiting You won", bar("{over:true,won:true,status:'You won!'}"));
        assertEquals("waiting active Computer won", bar("{over:true,status:'Computer won · Mate'}"));
        assertEquals("plain plain Draw", bar("{over:true,status:\"It's a draw · Stalemate\"}"));
        assertEquals("plain plain Game over", bar("{over:true,status:'Game over'}"));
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
        assertEquals("Your turn", spoken(shown()));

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

    private static WebView web(View v) {
        if (v instanceof WebView) return (WebView) v;
        if (v instanceof ViewGroup) {
            ViewGroup g = (ViewGroup) v;
            for (int i = 0; i < g.getChildCount(); i++) {
                WebView f = web(g.getChildAt(i));
                if (f != null) return f;
            }
        }
        return null;
    }

    private static WebResourceRequest request(String url, boolean main) {
        return new WebResourceRequest() {
            public Uri getUrl() { return Uri.parse(url); }
            public boolean isForMainFrame() { return main; }
            public boolean isRedirect() { return false; }
            public boolean hasGesture() { return true; }
            public String getMethod() { return "GET"; }
            public Map<String, String> getRequestHeaders() { return new HashMap<>(); }
        };
    }

    /** Follows a link in the picker, and says whether the app kept the page from it. */
    private boolean follow(WebView w, String url) {
        boolean kept = shadowOf(w).getWebViewClient().shouldOverrideUrlLoading(w, request(url, true));
        deliver();
        return kept;
    }

    @Test
    public void switchesGames() {
        add();
        shown().findViewById(R.id.widget_switch).performClick();
        WidgetSetupActivity a = openSetup();
        WebView w = web(a.getWindow().getDecorView());
        assertEquals("https://zolvery.com/widget/pick?current=first&shell=android&pair=1",
                shadowOf(w).getLastLoadedUrl());
        assertTrue(w.getSettings().getJavaScriptEnabled());
        assertFalse(w.getSettings().getAllowFileAccess());
        View cover = ((ViewGroup) w.getParent()).getChildAt(1);
        assertEquals(View.VISIBLE, cover.getVisibility());
        shadowOf(w).getWebViewClient().onPageFinished(w, shadowOf(w).getLastLoadedUrl());
        assertEquals(View.GONE, cover.getVisibility());
        pass(WidgetPicker.LIMIT_MS);
        assertFalse(shadowOf(w).wasDestroyCalled());

        int calls = server.calls.size();
        assertFalse(follow(w, "https://zolvery.com/widget/pick?q=chess"));
        for (String out : new String[] {
            "https://zolvery.com/", "https://zolvery.com/widget/second", "http://zolvery.com/widget/pick/second",
            "https://example.com/widget/pick/second", "https://zolvery.com:444/widget/pick/second",
            "https://zolvery.com/widget/pick/", "https://zolvery.com/widget/pick/a/b",
            "https://zolvery.com/widget/pick/..%2Fx", "intent://widget/pick/second"
        }) assertTrue(out, follow(w, out));
        assertTrue(shadowOf(w).getWebViewClient()
                .shouldOverrideUrlLoading(w, request("https://zolvery.com/widget/pick/second", false)));
        assertFalse(a.isFinishing());
        assertEquals(calls, server.calls.size());

        assertTrue(follow(w, "https://zolvery.com/widget/pick/second"));
        assertTrue(a.isFinishing());
        assertEquals("/api/widgets/second {}", lastCall());
    }

    @Test
    public void keepsThePickerBehindTheAgeCheck() {
        add();
        shown().findViewById(R.id.widget_switch).performClick();
        AgeSource.given = play = new FakePlay().range(0, 12);
        WidgetGate.forget();
        View root = openSetup().getWindow().getDecorView();
        assertNotNull(find(root, "Zolvery is for ages 13 and up"));
        assertNull(web(root));
    }

    @Test
    public void hearsAChoiceMadeInPlace() {
        add();
        shown().findViewById(R.id.widget_switch).performClick();
        WidgetSetupActivity a = openSetup();
        WebView w = web(a.getWindow().getDecorView());
        shadowOf(w).getWebViewClient().doUpdateVisitedHistory(w, "https://zolvery.com/widget/pick/second", false);
        deliver();
        assertTrue(a.isFinishing());
        assertEquals("/api/widgets/second {}", lastCall());
    }

    @Test
    public void offersAnotherTryWhenThePickerFails() {
        add();
        shown().findViewById(R.id.widget_switch).performClick();
        WidgetSetupActivity a = openSetup();
        View root = a.getWindow().getDecorView();
        WebView w = web(root);
        shadowOf(w).getWebViewClient().onReceivedHttpError(
                w, request("https://zolvery.com/widget/pick", true),
                new WebResourceResponse("text/html", "utf-8", 502, "Bad", new HashMap<>(), null));
        idle();
        assertNotNull(find(root, "Can't reach Zolvery"));
        assertTrue(shadowOf(w).wasDestroyCalled());
        assertNull(web(root));

        find(root, app.getString(R.string.age_retry)).performClick();
        idle();
        assertNotNull(web(root));
        disconnect();
        pass(WidgetPicker.LIMIT_MS);
        idle();
        assertNotNull(find(root, "You're offline"));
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
            View stage = v.findViewById(R.id.widget_stage);
            View foot = v.findViewById(R.id.widget_foot);
            View card = v.findViewById(android.R.id.background);
            assertEquals(1.5, (double) board.getWidth() / board.getHeight(), 0.02);
            assertEquals(board.getLeft(), cells.getLeft());
            assertEquals(board.getTop(), cells.getTop());
            assertEquals(board.getRight(), cells.getRight());
            assertEquals(board.getBottom(), cells.getBottom());
            assertEquals(board.getHeight(), stage.getHeight());
            // Three pixels to a dp.
            assertEquals(stage.getBottom() + 12, foot.getTop());
            assertEquals(108, foot.getHeight());
            assertEquals(stage.getWidth(), foot.getWidth());
            assertEquals(Math.min(size[0] - 60, Math.max(900, board.getWidth())), foot.getWidth());
            assertEquals(card.getHeight(), foot.getBottom() + 12);
            assertEquals(card.getWidth(), stage.getWidth() + 2 * stage.getLeft());
            assertTrue(card.getWidth() == size[0] || card.getHeight() == size[1]);
        }
    }

    @Test
    public void keepsTheBarsShapeWithScores() throws JSONException {
        server.extra = new JSONObject("{pieces:['x','y'],up:0,scores:[14,9]}");
        add();
        resize(340);
        View v = shown();
        lay(v, 1020, 1110);
        assertEquals(3 * 72, v.findViewById(R.id.widget_me).getWidth());
        assertEquals(3 * 72, v.findViewById(R.id.widget_them).getWidth());

        // Narrower widgets close up, then leave the scores out.
        assertEquals(3 * 58, sideAt(280));
        assertEquals(3 * 32, sideAt(250));
    }

    private void resize(int dp) {
        Bundle o = new Bundle();
        o.putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, dp);
        AppWidgetManager m = AppWidgetManager.getInstance(app);
        m.updateAppWidgetOptions(id, o);
        new GameWidget().onAppWidgetOptionsChanged(app, m, id, o);
        idle();
    }

    private int sideAt(int dp) {
        resize(dp);
        lay(shown(), dp * 3, 1000);
        return shown().findViewById(R.id.widget_me).getWidth();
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
        shoot(dir, view.failed(WidgetBar.Trouble.BATTERY).apply(app, new FrameLayout(app)), "failed");
        JSONObject s = store.read(id).getJSONObject("state");
        shoot(dir, view.board(s, s, 0, true, WidgetBar.Trouble.BATTERY)
                .apply(app, new FrameLayout(app)), "offline");
        s.put("over", true).put("won", true).put("winner", 0).put("status", "You won!")
                .put("taps", new JSONArray());
        s.remove("up");
        s.remove("note");
        shoot(dir, view.board(s, s, 0, true, null).apply(app, new FrameLayout(app)), "won");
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
