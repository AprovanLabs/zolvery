package app.aprovan.zolvery;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.util.AtomicFile;
import android.util.Base64;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.regex.Pattern;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The key that lets widgets reach their player's matches, and the pairing that gets one.
 * The session lives in the browser, so the player approves there and the app collects the
 * key with a secret it kept. See WIDGET_PAIRING in zolvery/platform. Safe from any thread.
 */
final class WidgetKey {
    static final String PAGE = "/widget/connect";
    static final String CLAIM = "/api/widget-key/claim";
    static final String MARK = "pair";
    static final String SCHEME = "app.aprovan.zolvery", HOST = "widget";
    /** How long the player has to sign in and approve. */
    static final long PATIENCE_MS = 30 * 60_000L;
    private static final Pattern SECRET = Pattern.compile("[A-Za-z0-9_-]{43}");
    private static final Pattern ID = Pattern.compile("[A-Za-z0-9_-]{1,80}");
    private static final Object LOCK = new Object();
    private static final int B64 = Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP;

    /** A pairing waiting for the player's approval. */
    static final class Pending {
        final String verifier, entry;
        final int widget;

        Pending(JSONObject o) {
            verifier = o.optString("verifier");
            entry = o.optString("entry");
            widget = o.optInt("widget", AppWidgetManager.INVALID_APPWIDGET_ID);
        }
    }

    private WidgetKey() {}

    static boolean isSecret(String s) {
        return s != null && SECRET.matcher(s).matches();
    }

    static boolean isId(String s) {
        return s != null && ID.matcher(s).matches();
    }

    /** An entry the server fills in. Only these are sent the key. */
    static boolean isEntry(String s) {
        return isId(s) && s.startsWith("_");
    }

    private static File file(Context c, String name) {
        return new File(c.getNoBackupFilesDir(), name);
    }

    /** The key held, or null. */
    static String held(Context c) {
        synchronized (LOCK) {
            File f = file(c, "widget-key");
            if (!f.exists()) return null;
            JSONObject o = WidgetStore.load(f);
            String key = o.optString("key");
            if (isSecret(key) && o.optLong("expires") > System.currentTimeMillis()) return key;
            new AtomicFile(f).delete();
            return null;
        }
    }

    static void keep(Context c, String key, long expires) throws JSONException {
        synchronized (LOCK) {
            WidgetStore.save(file(c, "widget-key"),
                    new JSONObject().put("key", key).put("expires", expires));
        }
    }

    /** Forgets `key`, unless another has taken its place. */
    static void drop(Context c, String key) {
        synchronized (LOCK) {
            if (key != null && key.equals(held(c))) new AtomicFile(file(c, "widget-key")).delete();
        }
    }

    /** SHA-256 in base64url: a pairing's challenge, and the mark on answers a key fetched. */
    static String digest(String s) {
        if (s == null) return null;
        try {
            return Base64.encodeToString(
                    MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8)), B64);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Begins a pairing for `entry` in widget `id`, and returns the page where it is approved. */
    static String begin(Context c, int id, String entry) {
        byte[] raw = new byte[32];
        new SecureRandom().nextBytes(raw);
        String verifier = Base64.encodeToString(raw, B64);
        try {
            synchronized (LOCK) {
                WidgetStore.save(file(c, "widget-pairing"), new JSONObject()
                        .put("verifier", verifier).put("entry", entry).put("widget", id)
                        .put("until", System.currentTimeMillis() + PATIENCE_MS));
            }
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        return PAGE + "?challenge=" + digest(verifier);
    }

    static Pending pending(Context c) {
        synchronized (LOCK) {
            File f = file(c, "widget-pairing");
            if (!f.exists()) return null;
            JSONObject o = WidgetStore.load(f);
            Pending p = new Pending(o);
            if (isSecret(p.verifier) && isEntry(p.entry) && o.optLong("until") > System.currentTimeMillis())
                return p;
            new AtomicFile(f).delete();
            return null;
        }
    }

    /** Whether `page` is where the pairing under way is approved. */
    static boolean awaits(Context c, Uri page) {
        if (!PAGE.equals(page.getEncodedPath())) return false;
        Pending p = pending(c);
        return p != null && digest(p.verifier).equals(page.getQueryParameter("challenge"));
    }

    static void end(Context c) {
        synchronized (LOCK) {
            new AtomicFile(file(c, "widget-pairing")).delete();
        }
    }

    static boolean calls(Uri u) {
        return u != null && SCHEME.equals(u.getScheme()) && HOST.equals(u.getEncodedAuthority());
    }

    /** Whether a call ends the pairing under way and the home screen should show next. */
    static boolean ends(Context c, Uri u) {
        String step = u.getEncodedPath();
        Pending p = pending(c);
        if (p == null) return false;
        if ("/cancel".equals(step)) return p.widget != AppWidgetManager.INVALID_APPWIDGET_ID;
        return "/paired".equals(step) && isSecret(u.getQueryParameter("code"));
    }

    /**
     * What to do about a call from the browser, which anyone could send. Only the address is
     * read. Null when there is nothing to do.
     */
    static Intent answer(Context c, Uri u) {
        String step = u.getEncodedPath();
        if ("/start".equals(step)) {
            String entry = u.getQueryParameter("entry");
            return isEntry(entry)
                    ? WidgetSetupActivity.pair(c, AppWidgetManager.INVALID_APPWIDGET_ID, entry) : null;
        }
        Pending p = pending(c);
        if (p == null) return null;
        if ("/cancel".equals(step)) {
            end(c);
            return null;
        }
        String code = u.getQueryParameter("code");
        return "/paired".equals(step) && isSecret(code)
                ? WidgetSetupActivity.claim(c, p.widget, p.entry, code) : null;
    }
}
