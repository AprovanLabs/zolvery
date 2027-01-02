/*
 * Copyright 2020 Google Inc.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
package app.aprovan.zolvery;

import android.app.ActivityManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import androidx.browser.customtabs.CustomTabsCallback;

public class LauncherActivity
        extends com.google.androidbrowserhelper.trusted.LauncherActivity {

    private static final String SHELL = "shell";
    private static final String ANDROID = "android";
    private static final String ALERT = "app.aprovan.zolvery.ALERT";

    /** The longest a link waits for this activity to appear before going to the browser. */
    static final long SETTLE_MS = 5000;

    private final Handler later = new Handler(Looper.getMainLooper());
    /** A link on its way to the browser. */
    private Intent elsewhere;
    private AgeCheck check;
    private AgeScreen screen;
    /** Null until the check answers. Kept only while this activity lives. */
    private AgeCheck.Outcome outcome;
    private boolean started, resumed, away, launched;

    /** The site opens only after the age check. */
    @Override
    protected boolean shouldLaunchImmediately() {
        return false;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        Uri called = getIntent().getData();
        if (WidgetKey.calls(called)) {
            // Keeps the library from opening this again in a task of its own.
            setIntent(new Intent(getIntent()).setData(null).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            super.onCreate(savedInstanceState);
            if (savedInstanceState == null) answer(called);
            finish();
            return;
        }
        if (Push.calls(called)) {
            setIntent(new Intent(getIntent()).setData(null).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            super.onCreate(savedInstanceState);
            String code = Push.code(called);
            // Stays in the caller's task, over the page that asked.
            if (savedInstanceState == null && code != null) startActivity(PushActivity.intent(this, code));
            finish();
            return;
        }
        elsewhere = getIntent().getBooleanExtra(ALERT, false) || AppLinks.keeps(this, called) ? null : AppLinks.inBrowser(this, called);
        if (elsewhere != null) {
            boolean waits = AppLinks.handedOver(getReferrer(), elsewhere);
            // Keeps the library from opening this again in a task of its own, or from
            // closing it at once while the site is open.
            setIntent(new Intent(getIntent()).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            super.onCreate(savedInstanceState);
            if (savedInstanceState != null) {
                elsewhere = null;
                finish();
            } else if (waits) {
                // Chrome steps back after handing over a redirected link. Android 14 applies
                // that late, so a link returned at once would leave the browser hidden.
                later.postDelayed(this::sendOn, SETTLE_MS);
            } else {
                sendOn();
            }
            return;
        }
        super.onCreate(savedInstanceState);
        // The library finishes at once when it has nothing to open.
        if (isFinishing()) return;
        check = AgeSource.create(this);
        screen = new AgeScreen(this, this::runCheck);
        screen.waiting();
    }

    @Override
    public void onEnterAnimationComplete() {
        super.onEnterAnimationComplete();
        sendOn();
    }

    private void sendOn() {
        Intent next = elsewhere;
        if (next == null) return;
        elsewhere = null;
        later.removeCallbacksAndMessages(null);
        try {
            startActivity(next);
        } catch (ActivityNotFoundException e) {
            WidgetFailure.warn("Couldn't open the browser", e);
        }
        finish();
    }

    /** A call from the page that connects widgets. `WidgetSetupActivity` runs the age check. */
    private void answer(Uri called) {
        boolean ends = WidgetKey.ends(this, called);
        Intent next = WidgetKey.answer(this, called);
        if (next != null) startActivity(next);
        if (ends) leave();
    }

    /** Closes the site, so that the home screen is what shows next. */
    private void leave() {
        ActivityManager all = getSystemService(ActivityManager.class);
        if (all == null) return;
        try {
            for (ActivityManager.AppTask task : all.getAppTasks()) {
                ComponentName root = task.getTaskInfo().baseIntent.getComponent();
                if (root != null && root.getClassName().equals(LauncherActivity.class.getName()))
                    task.finishAndRemoveTask();
            }
        } catch (RuntimeException e) {
            WidgetFailure.warn("Couldn't close the site", e);
        }
    }

    /** Opens a page of the site, through the age check. */
    static Intent opening(Context context, String path) {
        return new Intent(Intent.ACTION_VIEW,
                Uri.parse("https://" + context.getString(R.string.hostName) + path))
                .setClass(context, LauncherActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    /** Opens the page a notification is about, through the age check. */
    static Intent alerting(Context context, String path) {
        return opening(context, path).putExtra(ALERT, true);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (check == null || launched || isFinishing()) return;
        resumed = true;
        boolean back = away;
        away = false;
        if (!started) runCheck();
        else if (outcome == AgeCheck.Outcome.PASSED) launch();
        // The player may have settled things in the Play Store meanwhile.
        else if (back && outcome != null && outcome != AgeCheck.Outcome.TOO_YOUNG) runCheck();
    }

    @Override
    protected void onPause() {
        super.onPause();
        resumed = false;
    }

    @Override
    protected void onStop() {
        super.onStop();
        away = true;
    }

    @Override
    protected void onRestart() {
        super.onRestart();
        if (launched) {
            GameWidget.refresh(this);
            Push.look(this);
        }
    }

    @Override
    protected void onDestroy() {
        elsewhere = null;
        later.removeCallbacksAndMessages(null);
        if (check != null) check.cancel();
        super.onDestroy();
    }

    private void runCheck() {
        started = true;
        outcome = null;
        screen.waiting();
        check.run(o -> {
            outcome = o;
            if (o != AgeCheck.Outcome.PASSED) {
                screen.show(o);
                return;
            }
            WidgetGate.passed();
            if (resumed) launch();
        });
    }

    private void launch() {
        if (isFinishing()) return;
        launched = true;
        launchTwa();
        Push.look(this);
    }

    @Override
    protected Uri getLaunchingUrl() {
        return AppLinks.channeled(Push.marked(this, marked(super.getLaunchingUrl())), AppLinks.internal(this));
    }

    /**
     * Tells the site it runs inside this app, which sells nothing and offers only the
     * phone apps' games, and that the app can connect its widgets. Links opened from
     * elsewhere arrive without the marks.
     */
    static Uri marked(Uri uri) {
        if (uri == null || uri.isOpaque()) return uri;
        boolean shell = ANDROID.equals(uri.getQueryParameter(SHELL));
        boolean pairs = uri.getQueryParameter(WidgetKey.MARK) != null;
        if (shell && pairs) return uri;
        Uri.Builder b = uri.buildUpon();
        if (!shell) b.appendQueryParameter(SHELL, ANDROID);
        if (!pairs) b.appendQueryParameter(WidgetKey.MARK, "1");
        return b.build();
    }

    @Override
    protected CustomTabsCallback getCustomTabsCallback() {
        // The default crashes the app when a page can't load, such as on a first start
        // without a connection. The browser's own error page lets the player try again.
        return new CustomTabsCallback() {
            @Override
            public void onNavigationEvent(int event, Bundle extras) {
                // The player may have moved in the app.
                if (event == TAB_HIDDEN) {
                    GameWidget.refresh(getApplicationContext());
                    Push.look(getApplicationContext());
                }
            }
        };
    }
}
