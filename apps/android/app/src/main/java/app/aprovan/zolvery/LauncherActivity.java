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

import android.net.Uri;
import android.os.Bundle;
import androidx.browser.customtabs.CustomTabsCallback;

public class LauncherActivity
        extends com.google.androidbrowserhelper.trusted.LauncherActivity {

    private static final String SHELL = "shell";
    private static final String ANDROID = "android";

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
        super.onCreate(savedInstanceState);
        // The library finishes at once when it has nothing to open.
        if (isFinishing()) return;
        check = AgeSource.create(this);
        screen = new AgeScreen(this, this::runCheck);
        screen.waiting();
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
    protected void onDestroy() {
        if (check != null) check.cancel();
        super.onDestroy();
    }

    private void runCheck() {
        started = true;
        outcome = null;
        screen.waiting();
        check.run(o -> {
            outcome = o;
            if (o != AgeCheck.Outcome.PASSED) screen.show(o);
            else if (resumed) launch();
        });
    }

    private void launch() {
        if (isFinishing()) return;
        launched = true;
        launchTwa();
    }

    @Override
    protected Uri getLaunchingUrl() {
        return marked(super.getLaunchingUrl());
    }

    /**
     * Tells the site it runs inside this app, which sells nothing and offers only the
     * phone apps' games. Links opened from elsewhere arrive without the mark.
     */
    static Uri marked(Uri uri) {
        if (uri == null || uri.isOpaque() || ANDROID.equals(uri.getQueryParameter(SHELL))) return uri;
        return uri.buildUpon().appendQueryParameter(SHELL, ANDROID).build();
    }

    @Override
    protected CustomTabsCallback getCustomTabsCallback() {
        // The default crashes the app when a page can't load, such as on a first start
        // without a connection. The browser's own error page lets the player try again.
        return new CustomTabsCallback();
    }
}
