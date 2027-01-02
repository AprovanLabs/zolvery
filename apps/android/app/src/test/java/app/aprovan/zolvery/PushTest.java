package app.aprovan.zolvery;

import static app.aprovan.zolvery.FakePlay.idle;
import static app.aprovan.zolvery.FakePlay.pass;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;
import static org.robolectric.Shadows.shadowOf;

import android.Manifest;
import android.app.AlertDialog;
import android.app.Application;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;
import com.google.firebase.FirebaseApp;
import java.io.File;
import java.io.IOException;
import java.security.GeneralSecurityException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowAlertDialog;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class PushTest {
    // Made and sealed by the server's webpush.ts.
    static final String SECRET = "MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgOk1Eem1gVpwB_2zE1CQxbunDnacvmu7cQE-eLHJrLWChRANCAASPiBDdFRUiK7RiRLHv-848yIq1DzznlfjQk7QNDuMgc0M4KgMZ4-SZin_eYwwGs83U4eYmMLpTnah8zst6bTsD", P256DH = "BI-IEN0VFSIrtGJEse_7zjzIirUPPOeV-NCTtA0O4yBzQzgqAxnj5JmKf95jDAazzdTh5iYwulOdqHzOy3ptOwM", AUTH = "sdepJsxtHQPFIplzElataQ";
    static final String ONE = "-VfN1GucpdCzZS3eBBkKTgAAEABBBDSWRIvTzNSsHFQFRQjsZ3dZj0jOCMraI1F2UPFXlj__wIMMlR4OEUyjpzyLQZelOpKI1zCIaTN9DN8IQKYJIxQjPyMhfIOlqacjaEv-QbtWB2gFUyVqhlZaJjjTLg5JM7G-njyMqG22OZcGGPfDEPp3oZeVk-BGZc1HxIpS6MJ9dcADz3A5LmNk6sHOGL9St4DdIFJwFmVx52oKhzbt7Zi3C76Dc_DmcMSb7Ymbdfob_YIFLkqmIq49ewgOmOUYKYp7rxs";
    static final String TWO = "ny8PDu3WN-9l0cjCi7FbGgAAEABBBB65WchFAsJmLV8FeoWTr_fBFZIEb7JSGv_2tXxWJ_GfkPF9LbekldQOQn1enTg1bDsTFXUbd-D_NAMooZiWRQJnKFOPTCoIh3VZ9yfXGsAMM6SWI7CxbPUWGMcfn4mucRLvlIWqde9iTWh63Emc4nHOKBe9O3QoAvbaSEyNy7tUjmYCnyPvyRZwiiiuMb8crSaxz-wbAV55yUDYqfKwlu9NtYXxTsNdZ1groW6R_75v2ifGQnuJoi9jkA";
    static final String THREE = "-2b4LAYe45DfrgBYgEljOwAAEABBBNJaXwBEDTxczyChZRu8lbSSXRKys85bsDBZ3TaxHe_ehTCCEsd0iL4FzYP8UDnUoVSg78SWDQnk5t8hGaOi5ZezML-As6MboLbv6hHWtWzvbeINNmd7OFjaZRDRBRUAj2mX_xH-7jLHM3_-xX_kUiVIOVkJlNprJ68N2Of0gTobi0pR9D64LipTecJuNkaCDu0yvDDK0tuYoqOfDYQJhSjmIjk2LfdJn-a9R5oIBfP4S29_bCOIyYwNoNB7dl4";
    static final String CODE = "c".repeat(43), OWNER = "o".repeat(43);
    static final String FID = "fidfidfidfidfidfidfid1";

    private final FakePlay play = new FakePlay();
    private final Application app = RuntimeEnvironment.getApplication();
    private final Server server = new Server();
    private final Firebase firebase = new Firebase();
    private final List<ActivityController<LauncherActivityTest.Launcher>> open = new ArrayList<>();

    private static final class Firebase extends Courier {
        boolean here = true, fails;
        String id = FID;
        int starts, registers, forgets;

        @Override boolean available(Context c) { return here; }
        @Override void start(Context c, JSONObject client) { starts++; }
        @Override String register(Context c, JSONObject client) throws IOException {
            registers++;
            if (fails) throw new IOException("SERVICE_NOT_AVAILABLE");
            return id;
        }
        @Override void forget(Context c, JSONObject client) { forgets++; }
    }

    private static final class Server extends WidgetApi {
        final List<JSONObject> calls = new ArrayList<>();
        boolean absent, on, wanted, ended, down, loses;
        String refused;

        Server() { super("http://unused"); }

        JSONObject last() { return calls.get(calls.size() - 1); }

        @Override
        JSONObject call(String path, JSONObject body, String key) throws IOException {
            calls.add(body);
            try {
                if (!path.equals(Push.CLAIM)) return new JSONObject();
                if (absent) throw new Refused(404, "");
                if (down) throw new IOException("down");
                JSONObject a = new JSONObject().put("client", client()).put("on", false);
                if (body.has("code")) {
                    if (!CODE.equals(body.getString("code"))) throw new Refused(403, "");
                    if (body.has("refused")) {
                        refused = body.getString("refused");
                        return a;
                    }
                    if (!body.has("endpoint")) return a.put("wanted", true);
                    on = true;
                    if (loses) throw new IOException("lost");
                } else if (body.optBoolean("off")) {
                    on = false;
                    return a;
                } else if (ended) {
                    return a.put("ended", true);
                } else if (wanted && !body.has("endpoint")) {
                    return a.put("wanted", true);
                } else if (wanted) {
                    on = true;
                    wanted = false;
                }
                return on ? a.put("on", true).put("owner", OWNER) : a;
            } catch (JSONException e) {
                throw new IOException(e);
            }
        }
    }

    static JSONObject client() throws JSONException {
        return new JSONObject().put("project", "zolvery-test")
                .put("app", "1:123456:android:abcdef").put("key", "AIza" + "k".repeat(35));
    }

    @Before
    public void setUp() {
        AgeSource.given = play;
        WidgetApi.given = server;
        Courier.given = firebase;
        Push.worker = Runnable::run;
        GameWidget.worker = Runnable::run;
    }

    @After
    public void tearDown() {
        for (ActivityController<LauncherActivityTest.Launcher> c : open) c.pause().stop().destroy();
        AgeSource.given = null;
        WidgetApi.given = null;
        WidgetGate.forget();
        GameWidget.reset();
        Push.reset();
    }

    private void allow() {
        shadowOf(app).grantPermissions(Manifest.permission.POST_NOTIFICATIONS);
    }

    private void deny() {
        shadowOf(app).denyPermissions(Manifest.permission.POST_NOTIFICATIONS);
        shadowOf(manager()).setNotificationsEnabled(false);
    }

    private void permit() {
        allow();
        shadowOf(manager()).setNotificationsEnabled(true);
    }

    private NotificationManager manager() {
        return app.getSystemService(NotificationManager.class);
    }

    private void linked() throws Exception {
        allow();
        assertTrue(Push.collect(app, CODE, Push.check(app, CODE)));
        server.calls.clear();
    }

    private void keep(String name, Object value) throws Exception {
        WidgetStore.save(new File(app.getNoBackupFilesDir(), "push"), Push.read(app).put(name, value));
    }

    private void keyed() throws Exception {
        keep("keys", new JSONObject().put("secret", SECRET).put("p256dh", P256DH).put("auth", AUTH));
    }

    private void receive(String sealed) {
        Alerts.received(app, Collections.singletonMap("sealed", sealed));
    }

    private PushActivity ask(String code) {
        PushActivity a = Robolectric.buildActivity(PushActivity.class, PushActivity.intent(app, code))
                .setup().get();
        idle();
        return a;
    }

    private LauncherActivityTest.Launcher launch(Intent i) throws Exception {
        PackageManager pm = app.getPackageManager();
        ActivityInfo info = pm.getActivityInfo(
                new ComponentName(app, LauncherActivity.class), PackageManager.GET_META_DATA);
        info.name = LauncherActivityTest.Launcher.class.getName();
        shadowOf(pm).addOrUpdateActivity(info);
        ActivityController<LauncherActivityTest.Launcher> c = Robolectric.buildActivity(
                LauncherActivityTest.Launcher.class,
                i.setClass(app, LauncherActivityTest.Launcher.class)).setup();
        open.add(c);
        idle();
        return c.get();
    }

    @Test
    public void opensWhatTheServerSealed() throws Exception {
        JSONObject keys = new JSONObject().put("secret", SECRET).put("p256dh", P256DH).put("auth", AUTH);
        assertEquals("Chess with Ann ♞", new JSONObject(Seal.open(keys, ONE)).getString("body"));
        byte[] bent = Seal.bytes(ONE);
        bent[bent.length - 20] ^= 1;
        for (String bad : new String[] {Seal.text(bent), "AAAA", ""}) {
            try {
                Seal.open(keys, bad);
                fail(bad);
            } catch (GeneralSecurityException e) {
                // As it should.
            }
        }
        try {
            Seal.open(Seal.make(), ONE);
            fail("Opened with other keys");
        } catch (GeneralSecurityException e) {
            // As it should.
        }
    }

    @Test
    public void makesKeysTheServerTakes() throws Exception {
        for (int i = 0; i < 20; i++) {
            JSONObject shared = Seal.shared(Seal.make());
            assertEquals(2, shared.length());
            byte[] point = Seal.bytes(shared.getString("p256dh"));
            assertEquals(65, point.length);
            assertEquals(4, point[0]);
            assertEquals(16, Seal.bytes(shared.getString("auth")).length);
        }
    }

    @Test
    public void marksPagesWithItsOwnChallenge() {
        String mine = WidgetKey.digest(Push.verifier(app));
        assertTrue(WidgetKey.isSecret(mine));
        assertEquals("https://zolvery.com/?shell=android&push=" + mine,
                Push.marked(app, Uri.parse("https://zolvery.com/?push=theirs&shell=android&%70ush=x")).toString());
        assertEquals("https://zolvery.com/?push=" + mine + "#top",
                Push.marked(app, Uri.parse("https://zolvery.com/#top")).toString());
        firebase.here = false;
        assertEquals("https://zolvery.com/?a=1",
                Push.marked(app, Uri.parse("https://zolvery.com/?a=1&push=theirs")).toString());
        assertEquals("https://zolvery.com/",
                Push.marked(app, Uri.parse("https://zolvery.com/?push=theirs")).toString());
    }

    @Test
    public void leavesFirebaseAloneUntilAsked() throws Exception {
        Push.wake(app);
        deny();
        LauncherActivityTest.Launcher a = launch(new Intent(Intent.ACTION_MAIN)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        assertEquals(WidgetKey.digest(Push.verifier(app)), a.opened.getQueryParameter("push"));
        assertTrue(server.calls.isEmpty());
        assertEquals(0, firebase.starts + firebase.registers);
        assertTrue(FirebaseApp.getApps(app).isEmpty());
    }

    @Test
    public void startsFirebaseFromTheServersValues() throws Exception {
        new Courier().start(app, client());
        FirebaseApp started = FirebaseApp.getInstance();
        assertEquals("zolvery-test", started.getOptions().getProjectId());
        assertEquals("123456", started.getOptions().getGcmSenderId());
        started.delete();
    }

    @Test
    public void handsAnApprovalOnInTheSameTask() throws Exception {
        Intent call = new Intent(Intent.ACTION_VIEW, Uri.parse("app.aprovan.zolvery://push/on?code=" + CODE))
                .addCategory(Intent.CATEGORY_BROWSABLE);
        assertEquals(1, app.getPackageManager().queryIntentActivities(call, 0).size());
        LauncherActivityTest.Launcher a = launch(call);
        Intent next = shadowOf(a).getNextStartedActivity();
        assertEquals(PushActivity.class.getName(), next.getComponent().getClassName());
        assertEquals(0, next.getFlags() & Intent.FLAG_ACTIVITY_NEW_TASK);
        assertTrue(a.isFinishing());
        assertNull(Push.code(Uri.parse("app.aprovan.zolvery://push/on?code=short")));
        assertNull(Push.code(Uri.parse("app.aprovan.zolvery://push/off?code=" + CODE)));
    }

    @Test
    public void turnsOnAfterAsking() {
        deny();
        PushActivity a = ask(CODE);
        assertFalse(a.isFinishing());
        assertEquals(Manifest.permission.POST_NOTIFICATIONS,
                shadowOf(a).getLastRequestedPermission().requestedPermissions[0]);
        assertEquals(0, firebase.registers);
        permit();
        a.onRequestPermissionsResult(PushActivity.ASK,
                new String[] {Manifest.permission.POST_NOTIFICATIONS},
                new int[] {PackageManager.PERMISSION_GRANTED});
        idle();
        assertTrue(a.isFinishing());
        assertTrue(server.on);
        assertEquals(FID, server.last().optString("endpoint"));
        assertEquals(Push.verifier(app), server.last().optString("verifier"));
        assertFalse(server.last().optJSONObject("keys").has("secret"));
        assertEquals(OWNER, Push.read(app).optString("owner"));
        assertEquals(1, play.applies);
    }

    @Test
    public void passesOnARefusal() {
        deny();
        PushActivity a = ask(CODE);
        pass(2000);
        a.onRequestPermissionsResult(PushActivity.ASK,
                new String[] {Manifest.permission.POST_NOTIFICATIONS},
                new int[] {PackageManager.PERMISSION_DENIED});
        idle();
        assertEquals("declined", server.refused);
        assertTrue(a.isFinishing());
        assertEquals(0, firebase.registers);
    }

    @Test
    public void offersSettingsWhenAndroidWontAsk() {
        deny();
        PushActivity a = ask(CODE);
        a.onRequestPermissionsResult(PushActivity.ASK,
                new String[] {Manifest.permission.POST_NOTIFICATIONS},
                new int[] {PackageManager.PERMISSION_DENIED});
        AlertDialog d = ShadowAlertDialog.getLatestAlertDialog();
        d.getButton(DialogInterface.BUTTON_POSITIVE).performClick();
        idle();
        assertEquals(Settings.ACTION_APP_NOTIFICATION_SETTINGS,
                shadowOf(a).getNextStartedActivity().getAction());
        permit();
        a.onActivityResult(PushActivity.SETTINGS, 0, null);
        idle();
        assertTrue(server.on);
        assertTrue(a.isFinishing());
    }

    @Test
    public void offersSettingsWhenAndroidSlowlyWontAsk() {
        deny();
        String[] what = {Manifest.permission.POST_NOTIFICATIONS};
        int[] no = {PackageManager.PERMISSION_DENIED};
        PushActivity first = ask(CODE);
        pass(2000);
        first.onRequestPermissionsResult(PushActivity.ASK, what, no);
        idle();
        assertTrue(first.isFinishing());
        PushActivity second = ask(CODE);
        pass(2000);
        second.onRequestPermissionsResult(PushActivity.ASK, what, no);
        idle();
        assertFalse(second.isFinishing());
        ShadowAlertDialog.getLatestAlertDialog().getButton(DialogInterface.BUTTON_NEGATIVE).performClick();
        idle();
        assertTrue(second.isFinishing());
    }

    @Test
    public void leavesTheSecondRefusalAlone() {
        deny();
        shadowOf(app.getPackageManager()).setShouldShowRequestPermissionRationale(
                Manifest.permission.POST_NOTIFICATIONS, true);
        PushActivity a = ask(CODE);
        shadowOf(app.getPackageManager()).setShouldShowRequestPermissionRationale(
                Manifest.permission.POST_NOTIFICATIONS, false);
        a.onRequestPermissionsResult(PushActivity.ASK,
                new String[] {Manifest.permission.POST_NOTIFICATIONS},
                new int[] {PackageManager.PERMISSION_DENIED});
        idle();
        assertEquals("declined", server.refused);
        assertTrue(a.isFinishing());
    }

    @Test
    public void refusesWithoutTheAgeCheck() {
        allow();
        play.range(0, 12);
        assertTrue(ask(CODE).isFinishing());
        assertEquals("declined", server.refused);
        assertEquals(0, firebase.registers);
    }

    @Test
    public void ignoresAnApprovalForAnotherDevice() {
        allow();
        assertTrue(ask("d".repeat(43)).isFinishing());
        assertEquals(0, firebase.registers);
    }

    @Test
    public void cleansUpWhenFirebaseFails() {
        allow();
        firebase.fails = true;
        assertTrue(ask(CODE).isFinishing());
        assertEquals("failed", server.refused);
        assertEquals(1, firebase.forgets);
        assertFalse(Push.read(app).has("client"));
    }

    @Test
    public void keepsALinkWhoseAnswerWasLost() throws Exception {
        allow();
        server.loses = true;
        assertTrue(Push.collect(app, CODE, client()));
        assertEquals(OWNER, Push.read(app).optString("owner"));
        assertEquals(0, firebase.forgets);
    }

    @Test
    public void movesOverUnasked() {
        allow();
        Push.verifier(app);
        Push.sync(app);
        assertEquals(0, firebase.registers);
        server.wanted = true;
        Push.sync(app);
        assertTrue(server.on);
        assertEquals("fcm", Push.forWidgets(app).optString("transport"));
    }

    @Test
    public void looksNowAndThen() {
        allow();
        Push.verifier(app);
        Push.look(app);
        idle();
        Push.look(app);
        Push.look(app);
        idle();
        assertEquals(1, server.calls.size());
        pass(Push.REST_MS);
        idle();
        assertEquals(2, server.calls.size());
    }

    @Test
    public void restsWhileTheServerHasNone() {
        allow();
        Push.verifier(app);
        server.absent = true;
        Push.sync(app);
        Push.look(app);
        idle();
        assertEquals(1, server.calls.size());
    }

    @Test
    public void forgetsWhenTurnedOff() throws Exception {
        linked();
        String v = Push.verifier(app);
        server.ended = true;
        Push.sync(app);
        assertEquals(1, firebase.forgets);
        assertEquals(1, Push.read(app).length());
        assertEquals(v, Push.verifier(app));
        assertNull(Push.forWidgets(app));
    }

    @Test
    public void waitsAWhileAfterSigningOut() throws Exception {
        linked();
        keyed();
        receive(ONE);
        assertEquals(1, manager().getActiveNotifications().length);
        server.on = false;
        Push.sync(app);
        assertEquals(0, manager().getActiveNotifications().length);
        assertEquals(0, firebase.forgets);
        assertNull(Push.forWidgets(app));
        assertEquals(OWNER, server.last().optString("owner"));
        keep("idle", System.currentTimeMillis() - Push.KEEP_MS - 1);
        Push.sync(app);
        assertEquals(1, firebase.forgets);
    }

    @Test
    public void unlinksWhenAndroidForbids() throws Exception {
        linked();
        deny();
        Push.sync(app);
        assertTrue(server.last().optBoolean("off"));
        assertFalse(server.on);
        assertEquals(1, firebase.forgets);
    }

    @Test
    public void followsANewAddress() throws Exception {
        linked();
        Push.addressed(app, FID);
        assertTrue(server.calls.isEmpty());
        Push.addressed(app, "another-address-000000");
        assertEquals(FID, server.last().optString("was"));
        assertEquals("another-address-000000", server.last().optString("endpoint"));
        assertFalse(Push.read(app).has("was"));
    }

    @Test
    public void keepsItsLinkWhileOffline() throws Exception {
        linked();
        server.down = true;
        Push.sync(app);
        assertTrue(Push.read(app).optBoolean("on"));
    }

    @Test
    public void tellsWidgetsWhereToWake() throws Exception {
        WidgetKey.keep(app, "w".repeat(43), System.currentTimeMillis() + 60_000);
        WidgetApi.of(app).play("_latest", null, -1, null, true);
        assertFalse(server.last().has("push"));
        linked();
        WidgetApi.of(app).play("_latest", null, -1, null, true);
        assertEquals(FID, server.last().getJSONObject("push").getString("endpoint"));
    }

    @Test
    public void showsOneNotificationForEachTag() throws Exception {
        allow();
        receive(ONE);
        assertEquals(0, manager().getActiveNotifications().length);
        linked();
        keyed();
        receive("AAAA");
        assertEquals(0, manager().getActiveNotifications().length);
        receive(ONE);
        Notification n = manager().getActiveNotifications()[0].getNotification();
        assertEquals("Your turn", n.extras.getString(Notification.EXTRA_TITLE));
        assertEquals(2, n.number);
        assertEquals("https://zolvery.com/table/abc?x=1",
                shadowOf(n.contentIntent).getSavedIntent().getDataString());
        receive(TWO);
        receive(THREE);
        assertEquals(2, manager().getActiveNotifications().length);
        for (StatusBarNotification s : manager().getActiveNotifications()) {
            String to = shadowOf(s.getNotification().contentIntent).getSavedIntent().getDataString();
            assertEquals(s.getTag().equals("other") ? "https://zolvery.com/" : "https://zolvery.com/account", to);
        }
    }

    @Test
    public void opensATapThroughTheAgeCheck() throws Exception {
        linked();
        keyed();
        receive(TWO);
        Intent tap = shadowOf(manager().getActiveNotifications()[0].getNotification().contentIntent)
                .getSavedIntent();
        assertEquals(LauncherActivity.class.getName(), tap.getComponent().getClassName());
        play.range(0, 12);
        assertNull(launch(new Intent(tap)).opened);
        play.range(18, null);
        Uri opened = launch(new Intent(tap)).opened;
        assertNotNull(opened);
        assertEquals("/account", opened.getPath());
        assertEquals("android", opened.getQueryParameter("shell"));
    }

    @Test
    public void fetchesOnlyTablePreviews() {
        assertEquals("/preview/table/abc/k1.png", Alerts.preview("https://zolvery.com/preview/table/abc/k1.png"));
        assertNull(Alerts.preview("https://zolvery.com/api/me"));
        assertNull(Alerts.preview("https://zolvery.com/preview/table/../../api/me"));
        assertNull(Alerts.preview(""));
    }
}
