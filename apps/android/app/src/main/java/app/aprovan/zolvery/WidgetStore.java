package app.aprovan.zolvery;

import android.content.Context;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.json.JSONException;
import org.json.JSONObject;

/** Each widget's game, kept in files that stay on this device. */
final class WidgetStore {
    private final File dir;

    WidgetStore(Context context) {
        dir = new File(context.getNoBackupFilesDir(), "widgets");
    }

    private File file(int id) {
        return new File(dir, id + ".json");
    }

    /** `{ slug, state, turn }`, or an empty object for a new widget. */
    JSONObject read(int id) {
        try {
            byte[] raw = new AtomicFile(file(id)).readFully();
            return new JSONObject(new String(raw, StandardCharsets.UTF_8));
        } catch (FileNotFoundException e) {
            return new JSONObject();
        } catch (IOException | JSONException e) {
            WidgetFailure.warn("Couldn't read a kept game", e);
            return new JSONObject();
        }
    }

    void write(int id, String slug, JSONObject state, int turn) {
        dir.mkdirs();
        AtomicFile f = new AtomicFile(file(id));
        FileOutputStream out = null;
        try {
            JSONObject o = new JSONObject().put("slug", slug).put("turn", turn);
            if (state != null) {
                state.remove("before");
                o.put("state", state);
            }
            out = f.startWrite();
            out.write(o.toString().getBytes(StandardCharsets.UTF_8));
            f.finishWrite(out);
        } catch (IOException | JSONException e) {
            WidgetFailure.warn("Couldn't keep a game", e);
            if (out != null) f.failWrite(out);
        }
    }

    void drop(int id) {
        new AtomicFile(file(id)).delete();
    }
}
