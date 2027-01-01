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
import androidx.browser.customtabs.CustomTabsCallback;

public class LauncherActivity
        extends com.google.androidbrowserhelper.trusted.LauncherActivity {

    private static final String SHELL = "shell";
    private static final String ANDROID = "android";

    @Override
    protected Uri getLaunchingUrl() {
        Uri uri = super.getLaunchingUrl();

        // Tells the site it runs inside this app, which sells nothing and offers only the
        // phone apps' games. Links opened from elsewhere arrive without the mark.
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
