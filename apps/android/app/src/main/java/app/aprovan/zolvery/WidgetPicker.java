package app.aprovan.zolvery;

import android.annotation.SuppressLint;
import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.Collections;

/**
 * The site's page for choosing a widget's game, described in docs/widgets.md. Each choice is a
 * link to `/widget/pick/<id>`, which this catches. The page can go nowhere else.
 */
final class WidgetPicker {
    static final String PATH = "/widget/pick";
    static final long LIMIT_MS = 20_000;

    interface Host {
        void shown();
        void chosen(String id);
        void failed(WidgetBar.Trouble trouble);
    }

    final WebView view;
    private final Context context;
    private final Uri origin;
    private final Host host;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final long began = SystemClock.elapsedRealtime();
    private boolean shown, over;

    /** Throws when the device has no working WebView. */
    @SuppressLint("SetJavaScriptEnabled")
    WidgetPicker(Context context, String current, Host host) {
        this.context = context.getApplicationContext();
        this.host = host;
        origin = Uri.parse(context.getString(R.string.widgetOrigin));
        view = new WebView(context);
        view.setBackgroundColor(context.getColor(R.color.backgroundColor));
        WebSettings s = view.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, false);
        view.setWebViewClient(new Client());

        Uri.Builder to = origin.buildUpon().path(PATH);
        if (WidgetKey.isId(current)) to.appendQueryParameter("current", current);
        main.postDelayed(() -> fail(new SocketTimeoutException("Page took too long")), LIMIT_MS);
        view.loadUrl(LauncherActivity.marked(to.build()).toString());
    }

    void close() {
        over = true;
        main.removeCallbacksAndMessages(null);
        view.stopLoading();
        if (view.getParent() instanceof ViewGroup) ((ViewGroup) view.getParent()).removeView(view);
        view.destroy();
    }

    private void fail(Exception e) {
        if (over) return;
        over = true;
        main.removeCallbacksAndMessages(null);
        WidgetBar.Trouble found =
                WidgetFailure.of(context, "Picker", e, SystemClock.elapsedRealtime() - began);
        // "This game stopped" would be the wrong thing to say about a list of games.
        final WidgetBar.Trouble trouble =
                found == WidgetBar.Trouble.STOPPED ? WidgetBar.Trouble.UNREACHABLE : found;
        // The host closes this view, which can't happen inside its own callback.
        main.post(() -> host.failed(trouble));
    }

    private boolean ours(Uri u) {
        return origin.getScheme().equals(u.getScheme())
                && origin.getEncodedAuthority().equals(u.getEncodedAuthority());
    }

    /** Whether to keep the page from going to `u`. */
    private boolean stops(Uri u) {
        if (over) return true;
        String path = u.getEncodedPath();
        if (ours(u) && path != null) {
            if (path.equals(PATH)) return false;
            if (path.startsWith(PATH + "/")) {
                String id = path.substring(PATH.length() + 1);
                if (WidgetKey.isId(id)) {
                    over = true;
                    main.removeCallbacksAndMessages(null);
                    host.chosen(id);
                    return true;
                }
            }
        }
        WidgetFailure.note("Picker kept from leaving its page");
        return true;
    }

    /**
     * Answers the page's one request for the list with what this widget's level and key may see.
     * The page alone would ask at level 1. The key stays out of the page. Null lets the request
     * through.
     */
    private WebResourceResponse list(WebResourceRequest r) {
        Uri u = r.getUrl();
        if (!"GET".equals(r.getMethod()) || r.isForMainFrame() || u == null || !ours(u)
                || !WidgetApi.LIST.equals(u.getEncodedPath()) || u.getEncodedQuery() != null) return null;
        try {
            WidgetApi api = WidgetApi.of(context);
            String list = api.list().toString();
            if (api.bared) GameWidget.rekeyed(context);
            return new WebResourceResponse("application/json", "utf-8", 200, "OK",
                    Collections.singletonMap("Cache-Control", "no-store"),
                    new ByteArrayInputStream(list.getBytes(StandardCharsets.UTF_8)));
        } catch (IOException | RuntimeException e) {
            // The page's own request still lists games.
            WidgetFailure.warn("Couldn't list the player's games", e);
            return null;
        }
    }

    private final class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            return list(r);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            return !r.isForMainFrame() || stops(r.getUrl());
        }

        @Override
        public void doUpdateVisitedHistory(WebView v, String url, boolean reload) {
            // A router that changes the address in place never asks above.
            if (over || url == null) return;
            Uri u = Uri.parse(url);
            if (stops(u) && !over) fail(new IOException("Page left the picker"));
        }

        @Override
        public void onPageFinished(WebView v, String url) {
            if (over || shown) return;
            shown = true;
            main.removeCallbacksAndMessages(null);
            host.shown();
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            if (r.isForMainFrame()) fail(new IOException(
                    "WebView error " + e.getErrorCode() + " " + e.getDescription()));
        }

        @Override
        public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse e) {
            if (r.isForMainFrame()) fail(new WidgetApi.Refused(e.getStatusCode(), ""));
        }

        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            fail(new IllegalStateException("WebView stopped"));
            return true;
        }
    }
}
