package app.aprovan.zolvery;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Path;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.net.Uri;
import android.util.Base64;
import android.view.View;
import android.widget.RemoteViews;
import java.util.HashSet;
import java.util.regex.Pattern;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Draws one moment of a widget game: the server's picture under a grid or a stage of tap targets. */
final class WidgetView {
    private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
    private static final int MOST_SIDE = 12;
    /** The pages every phone app opens: APP_LINKS in zolvery/platform. */
    private static final Pattern LINKS = Pattern.compile("/(table/.+|t/.+|play/.+|tables)([?#].*)?");
    private static final Pattern ACTION = Pattern.compile("[a-z0-9_-]{1,40}");

    private final Context context;
    private final int id;

    WidgetView(Context context, int id) {
        this.context = context;
        this.id = id;
    }

    /** A card with an icon and a few words on it. */
    private RemoteViews message(int icon, int words, int hint, PendingIntent tap) {
        return message(icon, context.getString(words), hint != 0 ? context.getString(hint) : null, tap);
    }

    private RemoteViews message(int icon, String words, String hint, PendingIntent tap) {
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_message);
        v.setImageViewResource(R.id.widget_mark, icon);
        v.setTextViewText(R.id.widget_status, words);
        v.setViewVisibility(R.id.widget_hint, hint != null ? View.VISIBLE : View.GONE);
        if (hint != null) v.setTextViewText(R.id.widget_hint, hint);
        if (tap != null) v.setOnClickPendingIntent(android.R.id.background, tap);
        // A launcher reuses the views of an earlier message.
        v.setViewVisibility(R.id.widget_switch, View.GONE);
        return v;
    }

    static boolean opens(String path) {
        return LINKS.matcher(path).matches();
    }

    static boolean acts(String action) {
        return ACTION.matcher(action).matches();
    }

    private PendingIntent choose() {
        return activity(WidgetSetupActivity.intent(context, id, false));
    }

    /** A message the server wrote. One that asks to sign in connects this widget. */
    private RemoteViews card(JSONObject game, JSONObject card) throws JSONException {
        String icon = card.optString("icon"), slug = game.optString("slug");
        int mark = icon.equals("play") ? R.drawable.widget_people
                : icon.equals("signin") ? R.drawable.widget_person
                : icon.equals("wait") ? R.drawable.widget_wait : R.drawable.widget_info;
        boolean connects = icon.equals("signin") && WidgetKey.isEntry(slug) && WidgetKey.held(context) == null;
        RemoteViews v = message(mark, card.getString("title"), WidgetBar.text(card.opt("text")),
                activity(connects ? WidgetSetupActivity.pair(context, id, slug) : open(game.optString("path"))));
        v.setViewVisibility(R.id.widget_switch, View.VISIBLE);
        v.setImageViewBitmap(R.id.widget_switch, button(R.drawable.widget_switch, false));
        v.setOnClickPendingIntent(R.id.widget_switch, choose());
        return v;
    }

    RemoteViews loading() {
        return message(R.drawable.splash, R.string.widget_loading, 0, null);
    }

    RemoteViews locked() {
        return message(
                R.drawable.splash,
                R.string.widget_locked,
                R.string.widget_locked_hint,
                activity(WidgetSetupActivity.intent(context, id, true)));
    }

    RemoteViews failed(WidgetBar.Trouble trouble) {
        return message(trouble.icon, trouble.title, trouble.hint, send(GameWidget.SHOW, 0, -1));
    }

    RemoteViews none() {
        return message(
                R.drawable.splash, R.string.widget_none, R.string.widget_none_hint, activity(open("")));
    }

    /**
     * `turn` numbers this drawing, so a tap meant for an earlier one is dropped. Without `live`,
     * `p` is the moment ahead of the computer's answer. `trouble` replaces the words in the
     * middle when the last tap didn't get through.
     */
    RemoteViews board(
            JSONObject state, JSONObject p, int turn, boolean live, WidgetBar.Trouble trouble)
            throws JSONException {
        JSONObject game = state.getJSONObject("game");
        JSONObject card = state.optJSONObject("card");
        if (card != null) return card(game, card);
        WidgetStage stage = WidgetStage.of(p);
        int rows = stage == null ? p.getInt("rows") : 0, cols = stage == null ? p.getInt("cols") : 0;
        if (stage == null && (rows < 1 || cols < 1 || rows > MOST_SIDE || cols > MOST_SIDE))
            throw new JSONException("Bad board");
        boolean barless = stage != null && stage.hideBar;
        RemoteViews v = new RemoteViews(context.getPackageName(),
                barless ? R.layout.widget_stage : R.layout.widget);
        v.setImageViewBitmap(R.id.widget_board, picture(p.getString("image"), stage));

        Set<Integer> taps = new HashSet<>();
        JSONArray t = stage == null ? p.getJSONArray("taps") : null;
        for (int i = 0; t != null && i < t.length(); i++) taps.add(t.getInt(i));
        boolean opens = p.optBoolean("opens");
        boolean holding = !opens && stage == null && p.optBoolean("holding");
        // Without a bar, only starting over mends a game that stopped.
        boolean restart = barless && live && trouble == WidgetBar.Trouble.STOPPED;
        PendingIntent page = activity(open(game.optString("path")));
        // Elsewhere on the board, a tap opens the game or looks for news.
        PendingIntent idle = !live ? null : restart ? send(GameWidget.AGAIN, turn, -1) : opens ? page
                : stage != null && stage.idle >= 0 ? send(GameWidget.TAP, turn, stage.idle)
                : WidgetBar.refreshes(state) && !holding ? send(GameWidget.TAP, turn, -1) : null;
        v.setOnClickPendingIntent(R.id.widget_cells, idle);
        if (restart) v.setContentDescription(R.id.widget_cells, context.getString(R.string.widget_play_again));
        else if (opens) v.setContentDescription(R.id.widget_cells,
                context.getString(R.string.widget_open, game.optString("name"), p.optString("status")));
        else v.setContentDescription(R.id.widget_cells, null);
        JSONArray labels = p.optJSONArray("labels");
        v.removeAllViews(R.id.widget_cells);
        if (stage != null && live && !opens && !restart)
            stage.lay(context.getPackageName(), v, R.id.widget_cells, across(stage),
                    (one, at, s) -> one.setOnClickPendingIntent(at, target(s, turn)));
        if (barless) {
            v.setViewVisibility(R.id.widget_trouble, trouble != null ? View.VISIBLE : View.GONE);
            if (trouble != null) {
                v.setImageViewBitmap(R.id.widget_trouble, pill(trouble));
                v.setContentDescription(R.id.widget_trouble, context.getString(trouble.title));
            }
            return v;
        }
        // A board that only opens the game is one target.
        for (int r = 0; r < rows && !opens; r++) {
            RemoteViews row = new RemoteViews(context.getPackageName(), R.layout.widget_row);
            for (int c = 0; c < cols; c++) {
                int cell = r * cols + c;
                RemoteViews one = new RemoteViews(context.getPackageName(), R.layout.widget_cell);
                if (labels != null) one.setContentDescription(R.id.widget_cell, labels.optString(cell));
                if (live && !opens && (holding || taps.contains(cell)))
                    one.setOnClickPendingIntent(R.id.widget_cell, send(GameWidget.TAP, turn, cell));
                row.addView(R.id.widget_row, one);
            }
            v.addView(R.id.widget_cells, row);
        }

        WidgetBar bar = new WidgetBar(context, state, p, !live);
        // A narrow widget closes up its gaps. Where scores would still crowd out the words,
        // they are left to the spoken status.
        int room = room();
        tight = room < (bar.scored ? 300 : 220);
        boolean scored = bar.scored && room >= 256;
        v.setImageViewBitmap(R.id.widget_me, side(bar.me, scored, false));
        v.setImageViewBitmap(R.id.widget_them, side(bar.them, scored, true));
        boolean signed = trouble != null || bar.words == null;
        int shown = signed ? R.id.widget_sign : bar.strong ? R.id.widget_news : R.id.widget_status;
        for (int each : new int[] {R.id.widget_status, R.id.widget_news, R.id.widget_sign})
            v.setViewVisibility(each, each == shown ? View.VISIBLE : View.GONE);
        if (signed) v.setImageViewBitmap(R.id.widget_sign, sign(trouble));
        else v.setTextViewText(shown, bar.words);
        String said = trouble != null ? context.getString(trouble.brief) : p.optString("status");
        v.setContentDescription(
                R.id.widget_open, context.getString(R.string.widget_open, game.optString("name"), said));
        v.setOnClickPendingIntent(R.id.widget_open, page);

        v.setImageViewBitmap(R.id.widget_switch, button(R.drawable.widget_switch, false));
        v.setOnClickPendingIntent(R.id.widget_switch, choose());
        int now = live ? turn : -1;
        if (state.has("action")) {
            JSONObject act = state.optJSONObject("action");
            String name = act == null ? "" : act.optString("id");
            boolean there = ACTION.matcher(name).matches();
            v.setViewVisibility(R.id.widget_again, there ? View.VISIBLE : View.INVISIBLE);
            if (!there) return v;
            String icon = act.optString("icon");
            v.setImageViewBitmap(R.id.widget_again, button(
                    icon.equals("again") ? R.drawable.widget_again
                            : icon.equals("refresh") ? R.drawable.widget_refresh : R.drawable.widget_next,
                    act.optBoolean("strong")));
            v.setContentDescription(R.id.widget_again, act.optString("label"));
            v.setOnClickPendingIntent(R.id.widget_again, send(GameWidget.ACT, now, -1));
            return v;
        }
        boolean over = p.optBoolean("over");
        boolean filled = over || trouble == WidgetBar.Trouble.STOPPED;
        v.setViewVisibility(R.id.widget_again, View.VISIBLE);
        v.setImageViewBitmap(R.id.widget_again, button(R.drawable.widget_again, filled));
        v.setContentDescription(
                R.id.widget_again,
                context.getString(over ? R.string.widget_play_again : R.string.widget_again));
        v.setOnClickPendingIntent(R.id.widget_again, send(GameWidget.AGAIN, now, -1));
        return v;
    }

    private PendingIntent target(WidgetStage.Spot s, int turn) {
        switch (s.does) {
            case WidgetStage.OPEN: return activity(open(s.what));
            case WidgetStage.AGAIN: return send(GameWidget.AGAIN, turn, -1);
            case WidgetStage.ACTION: return send(GameWidget.ACT, turn, -1, s.what);
            case WidgetStage.PICK: return choose();
            default: return send(GameWidget.TAP, turn, s.cell);
        }
    }

    /** The full game, through the launcher and its age check. */
    private Intent open(String path) {
        if (LINKS.matcher(path).matches()) return LauncherActivity.opening(context, path);
        return new Intent(context, LauncherActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                .setAction(Intent.ACTION_MAIN);
    }

    private PendingIntent activity(Intent i) {
        return PendingIntent.getActivity(context, id, i, FLAGS);
    }

    private PendingIntent send(String action, int turn, int cell) {
        return send(action, turn, cell, null);
    }

    private PendingIntent send(String action, int turn, int cell, String spot) {
        Intent i = GameWidget.intent(context, action, id)
                // Intents that differ only in extras would share one PendingIntent, and a tap on an
                // earlier board would then pass for one on this board.
                .setData(Uri.parse("zolvery-widget://" + id + "/" + turn + "/" + cell
                        + (spot == null ? "" : "/" + spot)))
                .addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
                .putExtra(GameWidget.TURN, turn)
                .putExtra(GameWidget.CELL, cell);
        if (spot != null) i.putExtra(GameWidget.SPOT, spot);
        return PendingIntent.getBroadcast(context, id, i, FLAGS);
    }

    private static final int[] DISCS = {0xFF7AA2FF, 0xFFFF9A62, 0xFF5FCF95, 0xFFC3A6FF};
    private static final int FAINT = 0x1F18181B;
    private boolean tight;

    /** About how many dp wide the bar is, from what the launcher says of this widget. */
    private int room() {
        Bundle o = AppWidgetManager.getInstance(context).getAppWidgetOptions(id);
        boolean wide = context.getResources().getConfiguration().orientation
                == Configuration.ORIENTATION_LANDSCAPE;
        int w = o == null ? 0 : o.getInt(
                wide ? AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH : AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH);
        return w > 0 ? w - 20 : 300;
    }

    /** The dp inside this widget's margins when held upright, or null when the launcher doesn't say. */
    private int[] inside() {
        Bundle o = AppWidgetManager.getInstance(context).getAppWidgetOptions(id);
        if (o == null) return null;
        int w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH);
        int h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        if (h <= 0) h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT);
        return w > 20 && h > 20 ? new int[] {w - 20, h - 20} : null;
    }

    /** The room to ask the server to lay a stage out in, or null. */
    int[] stageRoom() {
        int[] in = inside();
        return in == null ? null : WidgetStage.room(in[0], in[1]);
    }

    /** About how many pixels wide `stage` shows. */
    private double across(WidgetStage stage) {
        int[] in = inside();
        double w = in == null ? 320 : in[0], h = in == null ? 340 : in[1];
        return dp((float) Math.min(w, h * stage.w / stage.h));
    }

    /** A blank picture `w` by 36dp, and a canvas that draws on it in dp. */
    private Bitmap blank(float w) {
        return Bitmap.createBitmap(Math.max(1, dp(w)), dp(36), Bitmap.Config.ARGB_8888);
    }

    private Canvas canvas(Bitmap b) {
        Canvas c = new Canvas(b);
        float d = context.getResources().getDisplayMetrics().density;
        c.scale(d, d);
        return c;
    }

    private static Paint paint(int color) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        p.setColor(color);
        return p;
    }

    private static Paint stroke(int color, float width) {
        Paint p = paint(color);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(width);
        return p;
    }

    private static Paint type(int color, float size, int weight) {
        Paint p = paint(color);
        p.setTextSize(size);
        p.setFontFeatureSettings("tnum");
        if (Build.VERSION.SDK_INT >= 28) p.setTypeface(Typeface.create(Typeface.DEFAULT, weight, false));
        else p.setTypeface(weight >= 700 ? Typeface.DEFAULT_BOLD : Typeface.create("sans-serif-medium", 0));
        return p;
    }

    private static float baseline(Paint p) {
        Paint.FontMetrics m = p.getFontMetrics();
        return 18 - (m.ascent + m.descent) / 2;
    }

    /** One side's piece in its ring, with its score. A null side leaves the room empty. */
    private Bitmap side(WidgetBar.Side s, boolean scored, boolean far) {
        int gap = tight ? 0 : 8, slot = scored ? (tight ? 58 : 64) : 32, between = tight ? 4 : 6;
        float w = gap + slot;
        Bitmap b = blank(w);
        if (s == null) return b;
        Canvas c = canvas(b);
        int ink = context.getColor(R.color.ink), muted = context.getColor(R.color.muted);
        float x = far ? w - gap - 16 : gap + 16, y = 18;

        boolean active = s.look == WidgetBar.ACTIVE, waiting = s.look == WidgetBar.WAITING;
        float ring = active ? 2 : 1.5f;
        c.drawCircle(x, y, 16 - ring / 2, stroke(active ? ink : FAINT, ring));

        c.saveLayerAlpha(x - 12, y - 12, x + 12, y + 12, waiting ? 89 : 255);
        Bitmap art = s.piece == null ? null : decode(s.piece);
        if (art != null) {
            c.drawBitmap(art, null, new RectF(x - 10, y - 10, x + 10, y + 10), paint(ink));
            art.recycle();
        } else {
            c.drawCircle(x, y, 9, paint(DISCS[s.seat % DISCS.length]));
            c.drawCircle(x, y, 9, stroke(context.getColor(R.color.widget_ink), 2));
        }
        c.restore();

        if (s.crown) crown(c, Math.max(8, Math.min(w - 8, far ? x + 13 : x - 13)), 8, ink);

        if (s.score != null) {
            Paint t = type(waiting ? muted : ink, 16, 700);
            float room = slot - 32 - between, wide = t.measureText(s.score), off = 16 + between;
            if (wide > room) t.setTextSize(16 * room / wide);
            t.setTextAlign(far ? Paint.Align.RIGHT : Paint.Align.LEFT);
            c.drawText(s.score, far ? x - off : x + off, baseline(t), t);
        }
        return b;
    }

    private void crown(Canvas c, float x, float y, int ink) {
        c.drawCircle(x, y, 8, paint(context.getColor(R.color.widget_gold)));
        c.drawCircle(x, y, 7.25f, stroke(ink, 1.5f));
        Path path = new Path();
        path.moveTo(x - 3.6f, y + 2.8f);
        path.lineTo(x - 4.4f, y - 2.4f);
        path.lineTo(x - 1.8f, y - 0.4f);
        path.lineTo(x, y - 3.4f);
        path.lineTo(x + 1.8f, y - 0.4f);
        path.lineTo(x + 4.4f, y - 2.4f);
        path.lineTo(x + 3.6f, y + 2.8f);
        path.close();
        Paint p = paint(ink);
        p.setStyle(Paint.Style.FILL_AND_STROKE);
        p.setStrokeJoin(Paint.Join.ROUND);
        p.setStrokeWidth(0.8f);
        c.drawPath(path, p);
    }

    /** An icon and a few words about `trouble`, or three dots while the computer thinks. */
    private Bitmap sign(WidgetBar.Trouble trouble) {
        if (trouble == null) {
            Bitmap b = blank(18);
            Canvas c = canvas(b);
            Paint p = paint(context.getColor(R.color.muted));
            for (int i = 0; i < 3; i++) c.drawCircle(2 + 7 * i, 18, 2, p);
            return b;
        }
        int ink = context.getColor(R.color.ink);
        String words = context.getString(trouble.brief);
        Paint t = type(ink, 14, 600);
        Bitmap b = blank(19 + t.measureText(words) + 1);
        Canvas c = canvas(b);
        icon(c, trouble.icon, ink, 7, 14);
        c.drawText(words, 19, baseline(t), t);
        return b;
    }

    /** The same words on a ground of their own, to lie over a stage. */
    private Bitmap pill(WidgetBar.Trouble trouble) {
        Bitmap words = sign(trouble);
        float w = 24 + words.getWidth() / context.getResources().getDisplayMetrics().density;
        Bitmap b = Bitmap.createBitmap(dp(w), dp(44), Bitmap.Config.ARGB_8888);
        Canvas c = canvas(b);
        RectF edge = new RectF(0.5f, 8.5f, w - 0.5f, 35.5f);
        c.drawRoundRect(edge, 14, 14, paint(context.getColor(R.color.widget_card)));
        c.drawRoundRect(edge, 14, 14, stroke(0x26161616, 1));
        new Canvas(b).drawBitmap(words, dp(12), dp(4), null);
        words.recycle();
        return b;
    }

    private void icon(Canvas c, int res, int color, float x, float size) {
        Drawable icon = context.getDrawable(res).mutate();
        icon.setTint(color);
        c.save();
        c.translate(x - size / 2, 18 - size / 2);
        c.scale(size / 48, size / 48);
        icon.setBounds(0, 0, 48, 48);
        icon.draw(c);
        c.restore();
    }

    /** A button at either end of the bar. */
    private Bitmap button(int res, boolean filled) {
        float w = tight ? 28 : 32;
        Bitmap b = blank(w);
        Canvas c = canvas(b);
        if (filled) {
            c.drawCircle(w / 2, 18, 14, paint(context.getColor(R.color.ink)));
            icon(c, res, 0xFFFFFFFF, w / 2, 13);
        } else icon(c, res, context.getColor(R.color.muted), w / 2, 15);
        return b;
    }

    private static Bitmap decode(String base64) {
        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    /** The picture with rounded corners and an ink edge, in the shape of its `stage` if it has one. */
    private Bitmap picture(String base64, WidgetStage stage) throws JSONException {
        Bitmap raw = decode(base64);
        if (raw == null) throw new JSONException("Bad picture");
        int w = raw.getWidth(), h = raw.getHeight();
        if (stage != null) {
            double ratio = stage.w / stage.h;
            // Small pictures keep enough pixels to hold the shape.
            double longer = Math.min(WidgetStage.PIXELS, Math.max(320, Math.max(w, h)));
            if (Math.abs((double) w / h / ratio - 1) > 0.01 || Math.max(w, h) != longer) {
                w = (int) Math.round(ratio >= 1 ? longer : longer * ratio);
                h = (int) Math.round(ratio >= 1 ? longer / ratio : longer);
            }
        }
        Bitmap out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(out);
        float unit = Math.max(w, h) / 320f;
        float edge = 2 * unit, round = 12 * unit;
        Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        BitmapShader shader = new BitmapShader(raw, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
        if (w != raw.getWidth() || h != raw.getHeight()) {
            Matrix fit = new Matrix();
            fit.setScale((float) w / raw.getWidth(), (float) h / raw.getHeight());
            shader.setLocalMatrix(fit);
        }
        fill.setShader(shader);
        if (stage != null && stage.bare) {
            c.drawRect(0, 0, w, h, fill);
            raw.recycle();
            out.setDensity(40);
            return out;
        }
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

    private int dp(float n) {
        return Math.round(n * context.getResources().getDisplayMetrics().density);
    }
}
