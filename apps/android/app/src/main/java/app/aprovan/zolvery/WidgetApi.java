package app.aprovan.zolvery;

import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The server's widget routes, described in docs/widgets.md and docs/widget-contract.md. */
class WidgetApi {
    static final String LIST = "/api/widgets";
    static final String LEVEL_HEADER = "X-Zolvery-Widget", LEVEL = "3";
    /** Tells the server an internal test build asks: CLIENT_HEADER in zolvery/platform. */
    static final String CLIENT_HEADER = "x-zolvery-client", INTERNAL_CLIENT = "android-internal";
    private static final int MOST = 2 * 1024 * 1024;
    private static final int CONNECT_MS = 3_000;
    private static final int READ_MS = 5_000;
    private static final long RETRY_MS = 500;

    /** Replaces the network in tests. */
    static WidgetApi given;

    /** The server answered with a refusal. */
    static final class Refused extends IOException {
        final int status;

        Refused(int status, String message) {
            super(message);
            this.status = status;
        }
    }

    private final String origin;
    Context context;
    /** The key the last request carried, or null. One thread uses an instance at a time. */
    String used;
    /** Whether the last request lost its key and went again without a token. */
    boolean bared;
    /** The room the widget asking has for a stage, or null when unknown. */
    int[] room;

    WidgetApi(String origin) {
        this.origin = origin;
    }

    static WidgetApi of(Context context) {
        WidgetApi api = given != null ? given : new WidgetApi(context.getString(R.string.widgetOrigin));
        api.used = null;
        api.bared = false;
        api.room = null;
        api.context = context.getApplicationContext();
        return api;
    }

    /**
     * Asks once more when the first try failed in a way that may pass. The server keeps nothing
     * about a game, and an entry's token is good for one move, so the same request twice plays
     * the move once.
     */
    private JSONObject ask(String path, JSONObject body, String key, boolean again) throws IOException {
        boolean held = WidgetJob.running();
        try {
            return call(path, body, key);
        } catch (IOException e) {
            // Android may have withheld the network until the job arrived.
            boolean joined = !(e instanceof Refused) && !WidgetFailure.unreadable(e) && WidgetJob.joined(held);
            // A request that was kept off the network never arrived, so even a quiet one goes now.
            if (!(again ? passes(e) : joined && passes(e))) throw e;
            WidgetFailure.warn("Trying " + path + " again", e);
            if (given == null && !joined) {
                try {
                    Thread.sleep(RETRY_MS);
                } catch (InterruptedException stop) {
                    Thread.currentThread().interrupt();
                    throw e;
                }
            }
            return call(path, body, key);
        }
    }

    /** Asks with the key held. When the server no longer knows it, forgets it and asks `bare` without. */
    private JSONObject keyed(String path, JSONObject body, JSONObject bare, boolean again) throws IOException {
        used = context == null ? null : WidgetKey.held(context);
        bared = false;
        if (used == null) return ask(path, body, null, again);
        try {
            return ask(path, body, used, again);
        } catch (Refused e) {
            if (e.status != 401) throw e;
            WidgetFailure.note("The widget key ended");
            WidgetKey.drop(context, used);
            used = null;
            bared = true;
            return ask(path, bare, null, again);
        }
    }

    /** Whether `e` says the request itself was wrong, so asking again won't help. */
    static boolean refuses(Exception e) {
        if (!(e instanceof Refused)) return false;
        int status = ((Refused) e).status;
        return status >= 400 && status < 500 && status != 429;
    }

    private boolean passes(IOException e) {
        // A busy server (429, 503) is left alone until the next tap.
        if (e instanceof Refused) {
            int status = ((Refused) e).status;
            return status >= 500 && status != 503;
        }
        if (WidgetFailure.unreadable(e)) return false;
        if (context == null) return true;
        return WidgetJob.running() ? WidgetFailure.opens(context) : WidgetFailure.reachable(context);
    }

    /** The games on offer, the default first. */
    JSONArray games() throws IOException {
        try {
            return list().getJSONArray("games");
        } catch (JSONException e) {
            throw new IOException(e);
        }
    }

    /** The whole answer that lists the games. */
    JSONObject list() throws IOException {
        return keyed(LIST, null, null, true);
    }

    /**
     * Starts a game without a token, shows it again with one, and taps `cell` or sends
     * `action` when given. A `quiet` refresh isn't tried again.
     */
    JSONObject play(String slug, String token, int cell, String action, boolean quiet) throws IOException {
        try {
            JSONObject body = screen();
            if (token != null) body.put("token", token);
            if (token != null && cell >= 0) body.put("cell", cell);
            else if (token != null && action != null) body.put("action", action);
            String path = LIST + "/" + URLEncoder.encode(slug, "UTF-8");
            if (WidgetKey.isEntry(slug)) {
                JSONObject push = context == null ? null : Push.forWidgets(context);
                if (push != null) body.put("push", push);
                return keyed(path, body, screen(), !quiet);
            }
            used = null;
            bared = false;
            return ask(path, body, null, !quiet);
        } catch (JSONException e) {
            throw new IOException(e);
        }
    }

    /** What every request to play says of the widget. */
    private JSONObject screen() throws JSONException {
        JSONObject body = new JSONObject();
        if (room != null) body.put("room", WidgetStage.json(room));
        return body.put("picker", true);
    }

    /** Collects the key a player approved. A code works once, so this isn't tried again. */
    JSONObject claim(String code, String verifier) throws IOException {
        try {
            return call(WidgetKey.CLAIM, new JSONObject().put("code", code).put("verifier", verifier), null);
        } catch (JSONException e) {
            throw new IOException(e);
        }
    }

    /** Collects an approval for notifications, or brings this device in step. */
    JSONObject link(JSONObject body) throws IOException {
        return ask(Push.CLAIM, body, null, !body.has("code"));
    }

    JSONObject call(String path, JSONObject body, String key) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(origin + path).openConnection();
        try {
            c.setConnectTimeout(CONNECT_MS);
            c.setReadTimeout(READ_MS);
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            if (path.equals(LIST) || path.startsWith(LIST + "/")) c.setRequestProperty(LEVEL_HEADER, LEVEL);
            if (path.equals(Push.CLAIM) && AppLinks.internal(context))
                c.setRequestProperty(CLIENT_HEADER, INTERNAL_CLIENT);
            if (key != null) c.setRequestProperty("Authorization", "Bearer " + key);
            if (body != null) {
                c.setRequestMethod("POST");
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                try (OutputStream out = c.getOutputStream()) {
                    out.write(body.toString().getBytes(StandardCharsets.UTF_8));
                }
            }
            int status = c.getResponseCode();
            if (status != 200) {
                String said = "";
                try {
                    said = new JSONObject(read(c.getErrorStream())).optString("error");
                } catch (IOException | JSONException e) {
                    // The status says enough.
                }
                throw new Refused(status, said);
            }
            return new JSONObject(read(c.getInputStream()));
        } catch (JSONException e) {
            throw new IOException(e);
        } finally {
            c.disconnect();
        }
    }

    private static String read(InputStream in) throws IOException {
        if (in == null) throw new IOException("No answer");
        try (InputStream from = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16 * 1024];
            for (int n; (n = from.read(buf)) > 0; ) {
                out.write(buf, 0, n);
                if (out.size() > MOST) throw new IOException("Answer too large");
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }
}
