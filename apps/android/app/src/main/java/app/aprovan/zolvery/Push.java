package app.aprovan.zolvery;

import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import java.io.File;
import java.io.IOException;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * This device's link to the notifications of the session in the browser. The app keeps a
 * secret and puts its digest in each page it opens. The page approves that digest and the app
 * collects the approval. See PUSH_LINK in zolvery/platform.
 */
final class Push {
    static final String CLAIM = "/api/notifications/claim";
    static final String MARK = "push", HOST = "push";
    static final String DECLINED = "declined", FAILED = "failed";
    /** The least time between two looks at the server. */
    static final long REST_MS = 15_000;
    /** The same while the server has no such notifications. */
    static final long ABSENT_MS = 60 * 60_000L;
    /** How often Firebase is asked whether the address changed. */
    static final long RENEW_MS = 24 * 3600_000L;
    /** How long a registration outlives its session, so signing in again needs no tap. */
    static final long KEEP_MS = 30 * 24 * 3600_000L;
    private static final Pattern APP = Pattern.compile("1:[0-9]{1,20}:android:[0-9a-f]{1,64}");

    private static final Object LOCK = new Object();
    private static final Executor WORKER = Executors.newSingleThreadExecutor();
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    /** Replaces the worker thread in tests. */
    static Executor worker = WORKER;
    private static long looked = -REST_MS;
    private static boolean looking;
    private static Runnable deferred;

    private Push() {}

    static void reset() {
        worker = WORKER;
        looked = -REST_MS;
        looking = false;
        if (deferred != null) MAIN.removeCallbacks(deferred);
        deferred = null;
        Courier.reset();
    }

    static void later(Runnable work) {
        worker.execute(work);
    }

    private static File file(Context c) {
        return new File(c.getNoBackupFilesDir(), "push");
    }

    /**
     * `{ verifier }`, and while registered `client`, `keys`, `endpoint`, `owner`, `on`,
     * `renewed`, and `idle`, when the link was found gone. `absent` is when the server last
     * had none.
     */
    static JSONObject read(Context c) {
        synchronized (LOCK) {
            return WidgetStore.load(file(c));
        }
    }

    private static void save(Context c, JSONObject o) {
        synchronized (LOCK) {
            WidgetStore.save(file(c), o);
        }
    }

    static String verifier(Context c) {
        synchronized (LOCK) {
            JSONObject o = read(c);
            String v = o.optString("verifier");
            if (WidgetKey.isSecret(v)) return v;
            v = Seal.text(Seal.random(32));
            try {
                save(c, new JSONObject().put("verifier", v));
            } catch (JSONException e) {
                throw new IllegalStateException(e);
            }
            return v;
        }
    }

    /** `page` carrying this device's challenge in place of any it came with. */
    static Uri marked(Context c, Uri page) {
        if (page == null || page.isOpaque()) return page;
        boolean offers = Courier.get().available(c);
        if (!offers && page.getQueryParameter(MARK) == null) return page;
        StringBuilder q = new StringBuilder();
        String was = page.getEncodedQuery();
        if (was != null)
            for (String part : was.split("&")) {
                String name = Uri.decode(part.split("=", 2)[0]);
                if (part.isEmpty() || MARK.equals(name)) continue;
                q.append(part).append('&');
            }
        if (offers) q.append(MARK).append('=').append(WidgetKey.digest(verifier(c)));
        else if (q.length() > 0) q.setLength(q.length() - 1);
        return page.buildUpon().encodedQuery(q.length() == 0 ? null : q.toString()).build();
    }

    /** The approval a call from the browser hands over, or null. Anyone could send one. */
    static String code(Uri u) {
        if (!calls(u) || !"/on".equals(u.getEncodedPath())) return null;
        String code = u.getQueryParameter("code");
        return WidgetKey.isSecret(code) ? code : null;
    }

    static boolean calls(Uri u) {
        return u != null && WidgetKey.SCHEME.equals(u.getScheme()) && HOST.equals(u.getEncodedAuthority());
    }

    /** Starts Firebase when the process starts, for a device that has registered. */
    static void wake(Context c) {
        JSONObject client = read(c).optJSONObject("client");
        if (client == null) return;
        try {
            Courier.get().start(c, client);
        } catch (JSONException | RuntimeException e) {
            WidgetFailure.warn("Couldn't start Firebase", e);
        }
    }

    /** Where to wake widgets, or null. Only a device with notifications on has one. */
    static JSONObject forWidgets(Context c) {
        JSONObject o = read(c);
        String at = o.optString("endpoint");
        if (!o.optBoolean("on") || at.isEmpty()) return null;
        try {
            return new JSONObject().put("transport", "fcm").put("endpoint", at);
        } catch (JSONException e) {
            return null;
        }
    }

    private static JSONObject claim(Context c, JSONObject body) throws IOException {
        return WidgetApi.of(c).link(body);
    }

    private static JSONObject asking(Context c, String code) throws JSONException {
        JSONObject body = new JSONObject().put("verifier", verifier(c));
        return code == null ? body : body.put("code", code);
    }

    private static JSONObject clientOf(JSONObject answer) throws JSONException {
        JSONObject client = answer.getJSONObject("client");
        if (!APP.matcher(client.getString("app")).matches()
                || client.getString("project").isEmpty() || client.getString("key").isEmpty())
            throw new JSONException("Bad client");
        return client;
    }

    // The calls below block, and run on the worker.

    /** Checks an approval and returns the values Firebase starts with. */
    static JSONObject check(Context c, String code) throws IOException, JSONException {
        return clientOf(claim(c, asking(c, code)));
    }

    static void refuse(Context c, String code, String why) {
        try {
            claim(c, asking(c, code).put("refused", why));
        } catch (IOException | JSONException e) {
            WidgetFailure.warn("Couldn't refuse notifications", e);
        }
    }

    /** Registers and collects the approval `code`. */
    static boolean collect(Context c, String code, JSONObject client) {
        JSONObject o = null;
        try {
            o = register(c, client);
            JSONObject answer = claim(c, device(asking(c, code), o));
            settle(c, o, answer);
            return answer.optBoolean("on");
        } catch (Exception e) {
            WidgetFailure.warn("Couldn't turn on notifications", e);
            if (o != null && !WidgetApi.refuses(e)) {
                // The server may have linked this device and its answer been lost.
                try {
                    JSONObject answer = claim(c, device(asking(c, null), o));
                    if (answer.optBoolean("on")) {
                        settle(c, o, answer);
                        return true;
                    }
                } catch (IOException | JSONException again) {
                    WidgetFailure.warn("Couldn't check notifications", again);
                }
            }
            refuse(c, code, FAILED);
            JSONObject now = read(c);
            if (!now.has("owner") && now.has("client")) end(c, now);
            return false;
        }
    }

    /** Makes sure this device has keys and an address. */
    private static JSONObject register(Context c, JSONObject client) throws Exception {
        verifier(c);
        JSONObject o = read(c);
        JSONObject had = o.optJSONObject("client");
        if (had != null && !had.optString("app").equals(client.optString("app"))) {
            end(c, o);
            o = read(c);
        }
        o.remove("absent");
        o.put("client", client);
        if (!o.has("keys")) o.put("keys", Seal.make());
        // Kept first, so that whatever Firebase makes can be cleaned up.
        save(c, o);
        String before = o.optString("endpoint");
        String now = Courier.get().register(c, client);
        if (!before.isEmpty() && !before.equals(now)) o.put("was", before);
        o.put("endpoint", now).put("renewed", System.currentTimeMillis());
        save(c, o);
        return o;
    }

    private static JSONObject device(JSONObject body, JSONObject o) throws JSONException {
        body.put("endpoint", o.getString("endpoint")).put("keys", Seal.shared(o.getJSONObject("keys")));
        if (o.has("was")) body.put("was", o.getString("was"));
        if (o.has("owner")) body.put("owner", o.getString("owner"));
        return body;
    }

    /** Keeps what the server answered. */
    private static void settle(Context c, JSONObject o, JSONObject answer) throws JSONException {
        boolean was = o.optBoolean("on");
        boolean moved = o.has("was");
        o.remove("was");
        if (answer.optBoolean("on")) {
            o.put("on", true).put("owner", answer.getString("owner"));
            o.remove("idle");
            save(c, o);
            if (!was || moved) GameWidget.rekeyed(c);
            return;
        }
        long idle = o.optLong("idle", System.currentTimeMillis());
        if (answer.optBoolean("ended") || !o.has("owner")
                || System.currentTimeMillis() - idle > KEEP_MS) {
            end(c, o);
            return;
        }
        o.put("on", false).put("idle", idle);
        save(c, o);
        if (was) Alerts.clear(c);
    }

    /** Forgets everything but the secret. */
    private static void end(Context c, JSONObject o) {
        Alerts.clear(c);
        try {
            save(c, new JSONObject().put("verifier", o.optString("verifier")));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        JSONObject client = o.optJSONObject("client");
        if (client != null) Courier.get().forget(c, client);
    }

    /** Firebase has an address for this device. */
    static void addressed(Context c, String id) {
        final Context app = c.getApplicationContext();
        later(() -> {
            JSONObject o = read(app);
            String before = o.optString("endpoint");
            if (before.isEmpty() || before.equals(id)) return;
            try {
                if (!o.has("was")) o.put("was", before);
                save(app, o.put("endpoint", id));
            } catch (JSONException e) {
                return;
            }
            sync(app);
        });
    }

    /** Brings this device in step with the server, from the main thread. */
    static void look(Context context) {
        final Context app = context.getApplicationContext();
        long now = System.currentTimeMillis();
        if (deferred != null || !Courier.get().available(app)) return;
        JSONObject o = read(app);
        if (!o.has("verifier") || now - o.optLong("absent") < ABSENT_MS) return;
        long tick = SystemClock.elapsedRealtime();
        long wait = looked + REST_MS - tick;
        if (looking || wait > 0) {
            // Something may have changed since the last look, so this one comes later.
            deferred = () -> {
                deferred = null;
                look(app);
            };
            MAIN.postDelayed(deferred, Math.max(wait, 1000));
            return;
        }
        looking = true;
        looked = tick;
        WidgetJob.run(app, () -> {}, done -> later(() -> {
            try {
                sync(app);
            } finally {
                MAIN.post(() -> {
                    looking = false;
                    done.run();
                });
            }
        }));
    }

    static void sync(Context c) {
        try {
            JSONObject o = read(c);
            JSONObject client = o.optJSONObject("client");
            boolean allowed = Alerts.allowed(c);
            if (client == null) {
                // Only a device that may already show notifications moves over unasked.
                if (!allowed) return;
                JSONObject answer = claim(c, asking(c, null));
                if (!answer.optBoolean("wanted")) return;
                o = register(c, clientOf(answer));
            } else if (!allowed) {
                if (o.has("endpoint"))
                    claim(c, asking(c, null).put("was", o.optString("was", o.getString("endpoint")))
                            .put("off", true));
                end(c, o);
                return;
            } else if (!o.has("endpoint") || System.currentTimeMillis() - o.optLong("renewed") > RENEW_MS) {
                try {
                    o = register(c, client);
                } catch (Exception e) {
                    if (!o.has("endpoint")) throw e;
                    WidgetFailure.warn("Couldn't renew the registration", e);
                }
            }
            settle(c, o, claim(c, device(asking(c, null), o)));
        } catch (WidgetApi.Refused e) {
            if (e.status == 404) absent(c);
            else WidgetFailure.warn("Couldn't check notifications", e);
        } catch (Exception e) {
            WidgetFailure.warn("Couldn't check notifications", e);
            JSONObject o = read(c);
            if (!o.has("owner") && o.has("client")) end(c, o);
        }
    }

    /** The server has no notifications of this kind. */
    private static void absent(Context c) {
        JSONObject o = read(c);
        if (o.has("client")) end(c, o);
        try {
            save(c, read(c).put("absent", System.currentTimeMillis()));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }
}
