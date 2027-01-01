package app.aprovan.zolvery;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.net.Uri;
import android.util.Base64;
import android.view.View;
import android.widget.RemoteViews;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Draws one moment of a widget game: the server's picture under a grid of tap targets. */
final class WidgetView {
    private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
    private static final int MOST_SIDE = 12;

    private final Context context;
    private final int id;

    WidgetView(Context context, int id) {
        this.context = context;
        this.id = id;
    }

    /** A card with only words on it. */
    RemoteViews message(String words, boolean retry, PendingIntent tap) {
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_message);
        v.setTextViewText(R.id.widget_status, words);
        v.setViewVisibility(R.id.widget_hint, retry ? View.VISIBLE : View.GONE);
        if (tap != null) v.setOnClickPendingIntent(android.R.id.background, tap);
        return v;
    }

    RemoteViews loading() {
        return message(context.getString(R.string.widget_loading), false, null);
    }

    RemoteViews locked() {
        return message(
                context.getString(R.string.widget_locked),
                false,
                activity(WidgetSetupActivity.intent(context, id, true)));
    }

    RemoteViews failed(String words) {
        return message(words, true, send(GameWidget.SHOW, 0, -1));
    }

    /**
     * `turn` numbers this drawing, so a tap meant for an earlier one is dropped.
     * `trouble` replaces the status when the last tap didn't get through.
     */
    RemoteViews board(JSONObject game, JSONObject p, int turn, boolean live, String trouble)
            throws JSONException {
        int rows = p.getInt("rows"), cols = p.getInt("cols");
        if (rows < 1 || cols < 1 || rows > MOST_SIDE || cols > MOST_SIDE)
            throw new JSONException("Bad board");
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget);
        v.setImageViewBitmap(R.id.widget_board, picture(p.getString("image")));

        Set<Integer> taps = new HashSet<>();
        JSONArray t = p.getJSONArray("taps");
        for (int i = 0; i < t.length(); i++) taps.add(t.getInt(i));
        boolean holding = p.optBoolean("holding");
        JSONArray labels = p.optJSONArray("labels");
        v.removeAllViews(R.id.widget_cells);
        for (int r = 0; r < rows; r++) {
            RemoteViews row = new RemoteViews(context.getPackageName(), R.layout.widget_row);
            for (int c = 0; c < cols; c++) {
                int cell = r * cols + c;
                RemoteViews one = new RemoteViews(context.getPackageName(), R.layout.widget_cell);
                if (labels != null) one.setContentDescription(R.id.widget_cell, labels.optString(cell));
                if (live && (holding || taps.contains(cell)))
                    one.setOnClickPendingIntent(R.id.widget_cell, send(GameWidget.TAP, turn, cell));
                row.addView(R.id.widget_row, one);
            }
            v.addView(R.id.widget_cells, row);
        }

        String status = trouble != null ? trouble : p.optString("status");
        boolean over = p.optBoolean("over");
        boolean won = trouble == null && p.optBoolean("won");
        v.setTextViewText(R.id.widget_status, status);
        v.setInt(R.id.widget_status, "setBackgroundResource", won ? R.drawable.widget_won : 0);
        int side = won ? dp(10) : 0, edge = won ? dp(3) : 0;
        v.setViewPadding(R.id.widget_status, side, edge, side, edge);
        v.setContentDescription(
                R.id.widget_open,
                context.getString(R.string.widget_open, status, game.optString("name")));
        PendingIntent open = activity(open(game.optString("path")));
        v.setOnClickPendingIntent(R.id.widget_open, open);
        v.setOnClickPendingIntent(R.id.widget_logo, open);

        v.setViewVisibility(R.id.widget_again, over ? View.GONE : View.VISIBLE);
        v.setViewVisibility(R.id.widget_play_again, over ? View.VISIBLE : View.GONE);
        PendingIntent again = send(GameWidget.AGAIN, live ? turn : -1, -1);
        v.setOnClickPendingIntent(R.id.widget_again, again);
        v.setOnClickPendingIntent(R.id.widget_play_again, again);
        v.setOnClickPendingIntent(
                R.id.widget_switch, activity(WidgetSetupActivity.intent(context, id, false)));
        return v;
    }

    /** The full game, through the launcher and its age check. */
    private Intent open(String path) {
        Intent i = new Intent(context, LauncherActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (!path.startsWith("/play/")) return i.setAction(Intent.ACTION_MAIN);
        return i.setAction(Intent.ACTION_VIEW)
                .setData(Uri.parse("https://" + context.getString(R.string.hostName) + path));
    }

    private PendingIntent activity(Intent i) {
        return PendingIntent.getActivity(context, id, i, FLAGS);
    }

    private PendingIntent send(String action, int turn, int cell) {
        Intent i = GameWidget.intent(context, action, id)
                // Intents that differ only in extras would share one PendingIntent, and a tap on an
                // earlier board would then pass for one on this board.
                .setData(Uri.parse("zolvery-widget://" + id + "/" + turn + "/" + cell))
                .addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
                .putExtra(GameWidget.TURN, turn)
                .putExtra(GameWidget.CELL, cell);
        return PendingIntent.getBroadcast(context, id, i, FLAGS);
    }

    /** The picture with rounded corners and an ink edge. */
    private Bitmap picture(String base64) throws JSONException {
        Bitmap raw;
        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            raw = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (IllegalArgumentException e) {
            raw = null;
        }
        if (raw == null) throw new JSONException("Bad picture");
        int w = raw.getWidth(), h = raw.getHeight();
        Bitmap out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(out);
        float unit = Math.max(w, h) / 320f;
        float edge = 2 * unit, round = 12 * unit;
        Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        fill.setShader(new BitmapShader(raw, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
        c.drawRoundRect(new RectF(0, 0, w, h), round, round, fill);
        Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeWidth(edge);
        line.setColor(context.getColor(R.color.widget_ink));
        float in = edge / 2;
        c.drawRoundRect(new RectF(in, in, w - in, h - in), round - in, round - in, line);
        raw.recycle();
        // A low density makes the picture ask for more room than any widget has, so it fills it.
        out.setDensity(40);
        return out;
    }

    private int dp(int n) {
        return Math.round(n * context.getResources().getDisplayMetrics().density);
    }
}
