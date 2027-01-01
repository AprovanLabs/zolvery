package app.aprovan.zolvery;

import android.content.Context;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONException;
import org.json.JSONObject;

/** Each widget's game, kept in files that stay on this device. */
final class WidgetStore {
    private final File dir;
    /** The room the next answer written was asked for in, or null. */
    int[] room;

    WidgetStore(Context context) {
        dir = new File(context.getNoBackupFilesDir(), "widgets");
    }

    private File file(int id) {
        return new File(dir, id + ".json");
    }

    /** `{ slug, state, turn }`, with `at` and `key` beside an answer that can change and `room` beside one asked for in a known room. Empty for a new widget. */
    JSONObject read(int id) {
        return load(file(id));
    }

    void write(int id, String slug, JSONObject state, int turn) {
        write(id, slug, state, turn, 0, null);
    }

    /** `at` is when `state` arrived, and `key` the digest of the key that fetched it. */
    void write(int id, String slug, JSONObject state, int turn, long at, String key) {
        try {
            JSONObject o = new JSONObject().put("slug", slug).put("turn", turn);
            if (state != null) {
                state.remove("before");
                o.put("state", state);
                if (at > 0) o.put("at", at);
                if (key != null && !key.isEmpty()) o.put("key", key);
                if (room != null) o.put("room", WidgetStage.json(room));
            }
            save(file(id), o);
        } catch (JSONException e) {
            WidgetFailure.warn("Couldn't keep a game", e);
        }
    }

    void drop(int id) {
        new AtomicFile(file(id)).delete();
    }

    /** Widgets with something kept. */
    List<Integer> ids() {
        List<Integer> out = new ArrayList<>();
        String[] names = dir.list();
        if (names != null)
            for (String n : names)
                if (n.matches("[0-9]{1,9}\\.json")) out.add(Integer.parseInt(n.substring(0, n.length() - 5)));
        return out;
    }

    static JSONObject load(File file) {
        try {
            byte[] raw = new AtomicFile(file).readFully();
            return new JSONObject(new String(raw, StandardCharsets.UTF_8));
        } catch (FileNotFoundException e) {
            return new JSONObject();
        } catch (IOException | JSONException e) {
            WidgetFailure.warn("Couldn't read a kept game", e);
            return new JSONObject();
        }
    }

    static void save(File file, JSONObject o) {
        file.getParentFile().mkdirs();
        AtomicFile f = new AtomicFile(file);
        FileOutputStream out = null;
        try {
            out = f.startWrite();
            out.write(o.toString().getBytes(StandardCharsets.UTF_8));
            f.finishWrite(out);
        } catch (IOException e) {
            WidgetFailure.warn("Couldn't keep a game", e);
            if (out != null) f.failWrite(out);
        }
    }
}
