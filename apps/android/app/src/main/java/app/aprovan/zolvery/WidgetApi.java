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

/** The server's widget routes, described in docs/widgets.md. */
class WidgetApi {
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

    WidgetApi(String origin) {
        this.origin = origin;
    }

    static WidgetApi of(Context context) {
        WidgetApi api = given != null ? given : new WidgetApi(context.getString(R.string.widgetOrigin));
        api.context = context.getApplicationContext();
        return api;
    }

    /**
     * Asks once more when the first try failed in a way that may pass. The server keeps nothing
     * about a game, so the same request twice plays the move once.
     */
    private JSONObject ask(String path, JSONObject body) throws IOException {
        boolean held = WidgetJob.running();
        try {
            return call(path, body);
        } catch (IOException e) {
            // Android may have withheld the network until the job arrived.
            boolean joined = !(e instanceof Refused) && !WidgetFailure.unreadable(e) && WidgetJob.joined(held);
            if (!passes(e)) throw e;
            WidgetFailure.warn("Trying " + path + " again", e);
            if (given == null && !joined) {
                try {
                    Thread.sleep(RETRY_MS);
                } catch (InterruptedException stop) {
                    Thread.currentThread().interrupt();
                    throw e;
                }
            }
            return call(path, body);
        }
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
            return ask("/api/widgets", null).getJSONArray("games");
        } catch (JSONException e) {
            throw new IOException(e);
        }
    }

    /** Starts a game without a token, shows it again with one, and taps `cell` when given. */
    JSONObject play(String slug, String token, int cell) throws IOException {
        try {
            JSONObject body = new JSONObject();
            if (token != null) body.put("token", token);
            if (token != null && cell >= 0) body.put("cell", cell);
            return ask("/api/widgets/" + URLEncoder.encode(slug, "UTF-8"), body);
        } catch (JSONException e) {
            throw new IOException(e);
        }
    }

    JSONObject call(String path, JSONObject body) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(origin + path).openConnection();
        try {
            c.setConnectTimeout(CONNECT_MS);
            c.setReadTimeout(READ_MS);
            c.setInstanceFollowRedirects(false);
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
