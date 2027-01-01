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

    WidgetApi(String origin) {
        this.origin = origin;
    }

    static WidgetApi of(Context context) {
        return given != null ? given : new WidgetApi(context.getString(R.string.widgetOrigin));
    }

    /** The games on offer, the default first. */
    JSONArray games() throws IOException {
        try {
            return call("/api/widgets", null).getJSONArray("games");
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
            return call("/api/widgets/" + URLEncoder.encode(slug, "UTF-8"), body);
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
