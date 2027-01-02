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
import android.content.ComponentName;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;
import com.google.android.gms.tasks.TaskCompletionSource;
import com.google.android.play.agesignals.AgeSignalsResult;
import com.google.android.play.agesignals.model.AgeSignalsErrorCode;
import com.google.android.play.agesignals.model.AgeSignalsStatus;
import com.google.android.play.agesignals.model.SignificantChangeStatus;
import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.List;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;
import org.robolectric.shadows.ShadowLog;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, qualifiers = "w360dp-h640dp-xxhdpi")
public class LauncherActivityTest {
    /** Records the address instead of opening a browser. */
    public static class Launcher extends LauncherActivity {
        Uri opened;

        @Override
        protected void launchTwa() {
            opened = getLaunchingUrl();
        }
    }

    private final FakePlay play = new FakePlay();
    private final Application app = RuntimeEnvironment.getApplication();
    private final List<ActivityController<Launcher>> open = new ArrayList<>();
    private ActivityController<Launcher> controller;

    @Before
    public void setUp() throws Exception {
        AgeSource.given = play;
        PackageManager pm = app.getPackageManager();
        ActivityInfo info = pm.getActivityInfo(
                new ComponentName(app, LauncherActivity.class), PackageManager.GET_META_DATA);
        info.name = Launcher.class.getName();
        shadowOf(pm).addOrUpdateActivity(info);
    }

    @After
    public void tearDown() {
        // The library counts live launchers in a static field.
        for (ActivityController<Launcher> c : open) c.pause().stop().destroy();
        AgeSource.given = null;
        WidgetGate.forget();
    }

    private Intent home() {
        return new Intent(Intent.ACTION_MAIN)
                .setClass(app, Launcher.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    private Launcher launch(Intent intent) {
        controller = Robolectric.buildActivity(Launcher.class, intent).setup();
        open.add(controller);
        idle();
        return controller.get();
    }

    private Launcher launch() {
        return launch(home());
    }

    private void comeBack() {
        controller.pause().stop().restart().start().resume();
        idle();
    }

    private static void texts(View v, List<TextView> out) {
        if (v instanceof TextView) out.add((TextView) v);
        if (v instanceof ViewGroup) {
            ViewGroup g = (ViewGroup) v;
            for (int i = 0; i < g.getChildCount(); i++) texts(g.getChildAt(i), out);
        }
    }

    private static List<TextView> texts(Launcher a) {
        List<TextView> out = new ArrayList<>();
        texts(a.findViewById(android.R.id.content), out);
        return out;
    }

    private static TextView find(Launcher a, String text) {
        for (TextView t : texts(a)) if (t.getText().toString().equals(text)) return t;
        return null;
    }

    private static void tap(Launcher a, String text) {
        TextView t = find(a, text);
        assertNotNull(text, t);
        t.performClick();
        idle();
    }

    private void installStore() {
        ComponentName store = new ComponentName(PlayStore.PACKAGE, "Home");
        shadowOf(app.getPackageManager()).addActivityIfNotPresent(store);
        IntentFilter f = new IntentFilter(Intent.ACTION_MAIN);
        f.addCategory(Intent.CATEGORY_LAUNCHER);
        shadowOf(app.getPackageManager()).addIntentFilterForActivity(store, f);
    }

    @Test
    public void opensTheSiteOnlyAfterTheCheck() {
        play.heldApplies = new TaskCompletionSource<>();
        Launcher a = launch();
        assertNull(a.opened);
        play.heldApplies.setResult(FakePlay.features(false));
        idle();
        assertEquals("https://zolvery.com/?shell=android&pair=1", a.opened.toString());
    }

    @Test
    public void checksLinksToo() {
        play.range(0, 12);
        Intent link = new Intent(Intent.ACTION_VIEW, Uri.parse("https://zolvery.com/play/chess"))
                .setClass(app, Launcher.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        Launcher a = launch(link);
        assertNull(a.opened);
        assertNotNull(find(a, "Zolvery is for ages 13 and up"));
    }

    @Test
    public void keepsLinksAfterTheCheck() {
        Intent link = new Intent(Intent.ACTION_VIEW, Uri.parse("https://zolvery.com/play/chess"))
                .setClass(app, Launcher.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        assertEquals("https://zolvery.com/play/chess?shell=android&pair=1", launch(link).opened.toString());
    }

    @Test
    public void onlyInternalBuildsClaimTheirChannel() {
        assertFalse(AppLinks.internal(app));
        assertEquals("https://zolvery.com/play/chess?shell=android&pair=1",
                launch(link("/play/chess?channel=internal&%63hannel=internal")).opened.toString());
        Uri page = Uri.parse("https://zolvery.com/?a=1&channel=other");
        assertEquals("https://zolvery.com/?a=1&channel=internal", AppLinks.channeled(page, true).toString());
        assertEquals("https://zolvery.com/?a=1", AppLinks.channeled(page, false).toString());
    }

    private void installBrowser() {
        ComponentName browser = new ComponentName("com.example.browser", "Tab");
        shadowOf(app.getPackageManager()).addActivityIfNotPresent(browser);
        IntentFilter f = new IntentFilter(Intent.ACTION_VIEW);
        f.addCategory(Intent.CATEGORY_DEFAULT);
        f.addCategory(Intent.CATEGORY_BROWSABLE);
        f.addDataScheme("https");
        shadowOf(app.getPackageManager()).addIntentFilterForActivity(browser, f);
    }

    private Intent link(String path) {
        return new Intent(Intent.ACTION_VIEW, Uri.parse("https://zolvery.com" + path))
                .setClass(app, Launcher.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    private void goesToBrowser(String path) {
        Launcher a = launch(link(path));
        assertTrue(path, a.isFinishing());
        assertNull(path, a.opened);
        Intent sent = shadowOf(a).getNextStartedActivity();
        assertEquals("com.example.browser", sent.getPackage());
        assertEquals("https://zolvery.com" + path, sent.getDataString());
    }

    private int claims(String path) {
        Intent seen = new Intent(Intent.ACTION_VIEW, Uri.parse("https://zolvery.com" + path))
                .addCategory(Intent.CATEGORY_BROWSABLE);
        return app.getPackageManager().queryIntentActivities(seen, 0).size();
    }

    @Test
    public void claimsEveryPageChromeAsksAbout() {
        for (String path : new String[] {"/", "/?shell=android&pair=1", "/account", "/widget/connect", "/table/abc", "/players/abc"})
            assertEquals(path, 1, claims(path));
    }

    @Test
    public void leavesSignInCallbacksAlone() {
        assertEquals(0, claims("/api/auth/callback?state=s&code=c"));
        assertEquals(0, claims("/api/auth/signin?next=/"));
    }

    @Test
    public void sendsOtherLinksToTheBrowser() {
        installBrowser();
        for (String path : new String[] {"", "/", "/account", "/api/auth/callback?state=s&code=c",
                "/widget/connect?challenge=x", "/tables/more"}) goesToBrowser(path);
        assertEquals(0, play.applies);
    }

    private Intent handedOver(String path) {
        return link(path).putExtra(Intent.EXTRA_REFERRER, Uri.parse("android-app://com.example.browser"));
    }

    @Test
    public void waitsBeforeReturningALinkTheBrowserHandedOver() {
        installBrowser();
        Launcher a = launch(handedOver("/account"));
        assertNull(shadowOf(a).getNextStartedActivity());
        a.onEnterAnimationComplete();
        assertEquals("https://zolvery.com/account", shadowOf(a).getNextStartedActivity().getDataString());
        assertTrue(a.isFinishing());
        pass(LauncherActivity.SETTLE_MS);
        assertNull(shadowOf(a).getNextStartedActivity());
        assertEquals(0, play.applies);
    }

    @Test
    public void returnsALinkWithoutAnAnimationWhileTheSiteIsOpen() {
        installBrowser();
        launch();
        Launcher a = launch(handedOver("/"));
        assertFalse(a.isFinishing());
        pass(LauncherActivity.SETTLE_MS);
        assertEquals("https://zolvery.com/", shadowOf(a).getNextStartedActivity().getDataString());
        assertTrue(a.isFinishing());
        assertNull(a.opened);
    }

    @Test
    public void keepsClaimedLinksAndNotifications() {
        installBrowser();
        for (String path : new String[] {"/table/abc", "/t/abc", "/play/chess", "/tables"})
            assertEquals("https://zolvery.com" + path + "?shell=android&pair=1",
                    launch(link(path)).opened.toString());
        assertNotNull(launch(link("/?shell=alert")).opened);
    }

    @Test
    public void keepsThePairingUnderWay() {
        installBrowser();
        String page = WidgetKey.begin(app, 0, "_latest");
        goesToBrowser("/widget/connect?challenge=other");
        assertEquals("https://zolvery.com" + page + "&shell=android&pair=1",
                launch(LauncherActivity.opening(app, page).setClass(app, Launcher.class)).opened.toString());
    }

    @Test
    public void opensOtherLinksWithoutABrowser() {
        assertNotNull(launch(link("/account")).opened);
    }

    @Test
    public void blocksYoungPlayers() {
        play.range(0, 12);
        Launcher a = launch();
        assertNull(a.opened);
        assertNotNull(find(a, "Zolvery is for ages 13 and up"));
        comeBack();
        assertEquals(1, play.applies);
        assertNull(a.opened);
        tap(a, "Close");
        assertTrue(a.isFinishing());
    }

    @Test
    public void checksAgainAfterVerifyingInTheStore() {
        installStore();
        play.status(AgeSignalsStatus.VERIFICATION_REQUIRED);
        Launcher a = launch();
        assertNull(a.opened);
        tap(a, "Open Play Store");
        Intent sent = shadowOf(a).getNextStartedActivity();
        assertEquals(PlayStore.PACKAGE, sent.getComponent().getPackageName());
        play.status(AgeSignalsStatus.SHARED);
        comeBack();
        assertNotNull(a.opened);
    }

    @Test
    public void fallsBackToTheStorePage() {
        play.status(AgeSignalsStatus.VERIFICATION_REQUIRED);
        Launcher a = launch();
        tap(a, "Open Play Store");
        Intent sent = shadowOf(a).getNextStartedActivity();
        assertEquals(PlayStore.PACKAGE, sent.getPackage());
        assertEquals("market://details?id=app.aprovan.zolvery", sent.getDataString());
    }

    @Test
    public void waitsForApproval() {
        play.change(SignificantChangeStatus.PENDING);
        Launcher a = launch();
        assertNull(a.opened);
        assertNotNull(find(a, "Waiting for approval"));
        play.change(SignificantChangeStatus.APPROVED);
        tap(a, "Try again");
        assertNotNull(a.opened);
    }

    @Test
    public void offersAnotherTry() {
        play.accessFails(AgeSignalsErrorCode.NETWORK_ERROR);
        Launcher a = launch();
        pass(5_000);
        assertNull(a.opened);
        assertNotNull(find(a, "Couldn't check your age range"));
        play.status(AgeSignalsStatus.SHARED);
        tap(a, "Try again");
        assertNotNull(a.opened);
    }

    @Test
    public void waitsForThePlayerBeforeOpening() {
        play.heldApplies = new TaskCompletionSource<>();
        Launcher a = launch();
        controller.pause().stop();
        play.heldApplies.setResult(FakePlay.features(false));
        idle();
        assertNull(a.opened);
        controller.restart().start().resume();
        assertNotNull(a.opened);
    }

    @Test
    public void keepsNothing() {
        ShadowLog.clear();
        play.result(AgeSignalsResult.builder()
                .setAgeLower(0)
                .setAgeUpper(12)
                .setInstallId("install-123"));
        Launcher a = launch();
        Bundle saved = new Bundle();
        controller.saveInstanceState(saved);
        assertFalse(saved.toString().toLowerCase().contains("age"));
        for (ShadowLog.LogItem l : ShadowLog.getLogs()) {
            assertFalse(l.msg, l.msg != null && l.msg.contains("install-123"));
        }
        assertEquals(0, files(new File(a.getApplicationInfo().dataDir)));
    }

    private static int files(File dir) {
        File[] in = dir.listFiles();
        int n = 0;
        if (in != null) for (File f : in) n += f.isDirectory() ? files(f) : 1;
        return n;
    }

    @Test
    public void hasNoWayAroundTheCheck() throws Exception {
        ActivityInfo[] all = app.getPackageManager()
                .getPackageInfo(app.getPackageName(), PackageManager.GET_ACTIVITIES)
                .activities;
        for (ActivityInfo i : all) {
            assertFalse(i.name, i.name.contains("Shortcut"));
            if (i.exported && !i.name.equals(Launcher.class.getName())) assertEquals(LauncherActivity.class.getName(), i.name);
        }
    }

    private Intent callback(String rest) {
        return new Intent(Intent.ACTION_VIEW, Uri.parse("app.aprovan.zolvery://widget" + rest))
                .setClass(app, Launcher.class);
    }

    @Test
    public void handsWidgetPairingsToTheirScreen() {
        Intent seen = new Intent(Intent.ACTION_VIEW, Uri.parse("app.aprovan.zolvery://widget/cancel"))
                .addCategory(Intent.CATEGORY_BROWSABLE);
        assertEquals(1, app.getPackageManager().queryIntentActivities(seen, 0).size());

        Launcher a = launch(callback("/paired?code=ccccccccccccccccccccccccccccccccccccccccccc"));
        assertTrue(a.isFinishing());
        assertNull(a.opened);
        assertNull(shadowOf(a).getNextStartedActivity());

        a = launch(callback("/start?entry=_latest"));
        assertTrue(a.isFinishing());
        assertNull(a.opened);
        assertEquals(WidgetSetupActivity.class.getName(),
                shadowOf(a).getNextStartedActivity().getComponent().getClassName());
    }

    @Test
    public void knowsWhoInstalledIt() {
        assertFalse(PlayStore.installed(app));
        shadowOf(app.getPackageManager())
                .setInstallSourceInfo(app.getPackageName(), PlayStore.PACKAGE, PlayStore.PACKAGE);
        assertTrue(PlayStore.installed(app));
    }

    @Test
    public void opensASideloadedBuildWithoutPlay() {
        AgeSource.given = null;
        Launcher a = launch();
        pass(AgeCheck.APPLIES_MS);
        assertNotNull(a.opened);
    }

    @Test
    public void takesAFixedAnswerInDebugBuilds() {
        AgeSource.given = null;
        Launcher a = launch(home().putExtra(AgeSource.EXTRA, "10"));
        assertNotNull(find(a, "Zolvery is for ages 13 and up"));
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    public void drawsEveryScreen() throws Exception {
        String dir = System.getProperty("zolvery.shots", "");
        Launcher a = launch();
        AgeScreen screen = new AgeScreen(a, () -> {});
        for (AgeCheck.Outcome o : AgeCheck.Outcome.values()) {
            if (o == AgeCheck.Outcome.PASSED || o == AgeCheck.Outcome.ASK) continue;
            screen.show(o);
            View v = a.findViewById(android.R.id.content);
            v.measure(
                    View.MeasureSpec.makeMeasureSpec(1080, View.MeasureSpec.EXACTLY),
                    View.MeasureSpec.makeMeasureSpec(1920, View.MeasureSpec.EXACTLY));
            v.layout(0, 0, 1080, 1920);
            assertTrue(texts(a).size() >= 3);
            for (TextView t : texts(a)) assertTrue(t.getText().toString(), t.getHeight() > 0);
            if (dir.isEmpty()) continue;
            Bitmap b = Bitmap.createBitmap(1080, 1920, Bitmap.Config.ARGB_8888);
            v.draw(new Canvas(b));
            new File(dir).mkdirs();
            try (FileOutputStream out = new FileOutputStream(new File(dir, o + ".png"))) {
                b.compress(Bitmap.CompressFormat.PNG, 100, out);
            }
        }
    }
}
