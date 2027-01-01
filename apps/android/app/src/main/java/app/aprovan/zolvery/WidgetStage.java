package app.aprovan.zolvery;

import android.graphics.Bitmap;
import android.view.View;
import android.widget.RemoteViews;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/** Freely placed areas over a picture of any shape, in place of the grid. Level 3 of docs/widget-contract.md. */
final class WidgetStage {
    private static final double SIDE = 10_000, RATIO = 4;
    private static final int MOST = 100, LAST_CELL = 9999;
    /** Pixels along the longer side of a stage's picture. */
    static final int PIXELS = 960;
    /** The room every mini view is tried in, and the most the server lays out. */
    private static final int LEAST_W = 320, LEAST_H = 340, MOST_W = 480, MOST_H = 640, STEP = 20;

    static final int NOTHING = 0, CELL = 1, OPEN = 2, AGAIN = 3, ACTION = 4, PICK = 5;

    static final class Spot {
        /** Edges in the stage's units, cut to the stage. */
        double left, top, right, bottom;
        final String label;
        final int does, cell;
        /** The page to open or the action to send. */
        final String what;
        final boolean round;
        int depth;

        Spot(double[] r, String label, int does, int cell, String what, boolean round) {
            left = r[0];
            top = r[1];
            right = r[2];
            bottom = r[3];
            this.label = label;
            this.does = does;
            this.cell = cell;
            this.what = what;
            this.round = round;
        }

        boolean meets(Spot o, double slack) {
            return left < o.right - slack && o.left < right - slack
                    && top < o.bottom - slack && o.top < bottom - slack;
        }
    }

    final double w, h;
    final List<Spot> spots = new ArrayList<>();
    /** The cell for a tap outside every spot, or -1. */
    final int idle;
    final boolean bare, hideBar;

    private WidgetStage(double w, double h, JSONObject s) {
        this.w = w;
        this.h = h;
        idle = cell(s.opt("idle"));
        bare = yes(s.opt("bare"));
        hideBar = yes(s.opt("hideBar"));
        JSONArray all = s.optJSONArray("spots");
        for (int i = 0; i < Math.min(MOST, all.length()); i++) {
            Spot one = spot(all.optJSONObject(i));
            if (one != null) spots.add(one);
        }
    }

    /** The stage of picture `p`, or null when it has none or one that can't be read. */
    static WidgetStage of(JSONObject p) {
        JSONObject s = p == null ? null : p.optJSONObject("stage");
        if (s == null || s.optJSONArray("spots") == null) return null;
        double w = number(s.opt("w")), h = number(s.opt("h"));
        if (!(w > 0 && h > 0 && w <= SIDE && h <= SIDE) || Math.max(w / h, h / w) > RATIO) return null;
        return new WidgetStage(w, h, s);
    }

    boolean offers(String action) {
        for (Spot s : spots) if (s.does == ACTION && s.what.equals(action)) return true;
        return false;
    }

    private Spot spot(JSONObject o) {
        JSONArray r = o == null ? null : o.optJSONArray("r");
        if (r == null || r.length() != 4) return null;
        double[] n = new double[4];
        for (int i = 0; i < 4; i++) {
            n[i] = number(r.opt(i));
            if (Double.isNaN(n[i]) || Double.isInfinite(n[i])) return null;
        }
        if (n[2] <= 0 || n[3] <= 0) return null;
        if (odd(o, "label", String.class) || odd(o, "open", String.class) || odd(o, "action", String.class)
                || odd(o, "again", Boolean.class) || odd(o, "pick", Boolean.class)) return null;
        int cell = cell(o.opt("cell"));
        if (cell < 0 && !o.isNull("cell")) return null;
        double[] cut = {Math.max(0, n[0]), Math.max(0, n[1]), Math.min(w, n[0] + n[2]), Math.min(h, n[1] + n[3])};
        if (cut[2] <= cut[0] || cut[3] <= cut[1]) return null;

        String label = o.optString("label", "");
        boolean round = yes(o.opt("round"));
        if (cell >= 0) return new Spot(cut, label, CELL, cell, null, round);
        if (!o.isNull("open")) {
            String path = o.optString("open");
            return new Spot(cut, label, WidgetView.opens(path) ? OPEN : NOTHING, -1, path, round);
        }
        if (yes(o.opt("again"))) return new Spot(cut, label, AGAIN, -1, null, round);
        if (!o.isNull("action")) {
            String id = o.optString("action");
            return new Spot(cut, label, WidgetView.acts(id) ? ACTION : NOTHING, -1, id, round);
        }
        if (yes(o.opt("pick"))) return new Spot(cut, label, PICK, -1, null, round);
        return label.isEmpty() ? null : new Spot(cut, label, NOTHING, -1, null, round);
    }

    private static boolean odd(JSONObject o, String key, Class<?> kind) {
        return !o.isNull(key) && !kind.isInstance(o.opt(key));
    }

    private static boolean yes(Object v) {
        return Boolean.TRUE.equals(v);
    }

    private static double number(Object v) {
        return v instanceof Number ? ((Number) v).doubleValue() : Double.NaN;
    }

    private static int cell(Object v) {
        double n = number(v);
        return n >= 0 && n <= LAST_CELL && n == Math.rint(n) ? (int) n : -1;
    }

    /**
     * The room to ask the server for, given `w` by `h` dp inside the margins, or null when
     * unknown. Many games fit only the shape they were tried in or a larger one, so a smaller
     * or wider widget asks for that shape and shows it scaled.
     */
    static int[] room(int w, int h) {
        if (w <= 0 || h <= 0) return null;
        int wide = Math.max(LEAST_W, Math.min(MOST_W, w / STEP * STEP));
        double tall = (double) h * wide / w;
        int least = (int) Math.ceil(wide * (double) LEAST_H / LEAST_W / 4) * 4;
        int high = Math.min(Math.min(MOST_H, wide * 2), Math.max(least, (int) tall / STEP * STEP));
        return new int[] {wide, high};
    }

    static int[] kept(JSONArray a) {
        if (a == null || a.length() != 2 || a.optInt(0) <= 0 || a.optInt(1) <= 0) return null;
        return new int[] {a.optInt(0), a.optInt(1)};
    }

    static JSONArray json(int[] room) {
        return new JSONArray().put(room[0]).put(room[1]);
    }

    /** Spots side by side between the same top and bottom. */
    private static final class Band {
        final double top, bottom;
        final int depth;
        final List<Spot> spots = new ArrayList<>();

        Band(Spot s) {
            top = s.top;
            bottom = s.bottom;
            depth = s.depth;
            spots.add(s);
        }

        boolean takes(Spot s, double slack) {
            if (s.depth != depth || Math.abs(s.top - top) > slack || Math.abs(s.bottom - bottom) > slack)
                return false;
            for (Spot o : spots) if (s.left < o.right - slack && o.left < s.right - slack) return false;
            return true;
        }
    }

    /** Cuts away what a later spot covers along a whole edge, as in a fanned hand. */
    private static void trim(Spot under, Spot over, double slack) {
        if (under.round || over.round || !under.meets(over, slack)) return;
        boolean rows = over.top <= under.top + slack && over.bottom >= under.bottom - slack;
        boolean cols = over.left <= under.left + slack && over.right >= under.right - slack;
        if (rows && over.left > under.left && over.right >= under.right - slack) under.right = over.left;
        else if (rows && over.right < under.right && over.left <= under.left + slack) under.left = over.right;
        else if (cols && over.top > under.top && over.bottom >= under.bottom - slack) under.bottom = over.top;
        else if (cols && over.bottom < under.bottom && over.top <= under.top + slack) under.top = over.bottom;
    }

    /** The spots in bands, lower ones first and otherwise from the top down. */
    private List<Band> bands() {
        double slack = Math.max(w, h) / 640;
        List<Spot> live = new ArrayList<>();
        for (Spot s : spots) if (s.does != NOTHING) live.add(s);
        // Lowest first, so each is cut by the whole of those above it.
        for (int i = 0; i < live.size(); i++)
            for (int j = i + 1; j < live.size(); j++) trim(live.get(i), live.get(j), slack);
        for (int i = 0; i < live.size(); i++)
            for (int j = 0; j < i; j++)
                if (live.get(i).meets(live.get(j), slack))
                    live.get(i).depth = Math.max(live.get(i).depth, live.get(j).depth + 1);

        List<Band> bands = new ArrayList<>();
        for (Spot s : spots) {
            Band home = null;
            for (Band b : bands)
                if (b.takes(s, slack)) {
                    home = b;
                    break;
                }
            if (home == null) bands.add(new Band(s));
            else home.spots.add(s);
        }
        for (Band b : bands) Collections.sort(b.spots, (x, y) -> Double.compare(x.left, y.left));
        Collections.sort(bands, (x, y) ->
                x.depth != y.depth ? x.depth - y.depth : Double.compare(x.top, y.top));
        return bands;
    }

    interface Target {
        void bind(RemoteViews v, int id, Spot s);
    }

    /**
     * Lays the spots over a picture that fills `into`. Before Android 12 a widget can't be given
     * sizes, so each length is the free side of a clear picture of the right shape, and the spots
     * follow the board to whatever size the launcher gives it. `across` is about how many pixels
     * wide the board will be, which only guides rounding.
     */
    void lay(String pkg, RemoteViews root, int into, double across, Target target) {
        Shapes shapes = new Shapes();
        double k = across / w;
        RemoteViews all = new RemoteViews(pkg, R.layout.widget_spots);
        for (Band b : bands()) {
            RemoteViews band = new RemoteViews(pkg, R.layout.widget_band);
            double top = 0;
            if (b.top * k >= 1) {
                Shape g = shapes.fit(across, b.top * k, true);
                band.setImageViewBitmap(R.id.widget_above, g.bitmap);
                top = g.length;
            } else band.setViewVisibility(R.id.widget_above, View.GONE);
            Shape tall = shapes.fit(across, Math.max(1, b.bottom * k - top), true);
            band.setImageViewBitmap(R.id.widget_tall, tall.bitmap);
            double high = Math.max(1, tall.length), at = 0;
            for (Spot one : b.spots) {
                double gap = one.left * k - at;
                if (gap >= 1) {
                    Shape g = shapes.fit(high, gap, false);
                    RemoteViews space = new RemoteViews(pkg, R.layout.widget_gap);
                    space.setImageViewBitmap(R.id.widget_gap, g.bitmap);
                    band.addView(R.id.widget_row, space);
                    at += g.length;
                }
                Shape f = shapes.fit(high, Math.max(1, one.right * k - at), false);
                at += f.length;
                RemoteViews v = new RemoteViews(pkg, R.layout.widget_spot);
                v.setImageViewBitmap(R.id.widget_spot, f.bitmap);
                if (!one.label.isEmpty()) v.setContentDescription(R.id.widget_spot, one.label);
                if (one.does != NOTHING) {
                    v.setInt(R.id.widget_spot, "setBackgroundResource",
                            one.round ? R.drawable.widget_press_round : R.drawable.widget_press);
                    target.bind(v, R.id.widget_spot, one);
                }
                band.addView(R.id.widget_row, v);
            }
            all.addView(R.id.widget_spots, band);
        }
        root.addView(into, all);
    }

    private static final class Shape {
        final Bitmap bitmap;
        /** How many pixels long it comes out at the expected size. */
        final double length;

        Shape(Bitmap bitmap, double length) {
            this.bitmap = bitmap;
            this.length = length;
        }
    }

    /** Small clear pictures of the shapes one drawing needs. */
    private static final class Shapes {
        private static final int MOST_SHORT = 128, MOST_LONG = 4096, MOST_AREA = 8000;
        private final Map<Integer, Bitmap> made = new HashMap<>();

        /**
         * A shape that comes out about `want` pixels long beside a `fixed` side, dropping the
         * fraction of a pixel as ImageView does.
         */
        Shape fit(double fixed, double want, boolean down) {
            int side = Math.max(1, (int) Math.round(fixed));
            double ratio = (want + 0.5) / side;
            double big = Math.max(ratio, 1 / ratio);
            int bw = 1, bh = 1, got = 0;
            double off = Double.MAX_VALUE;
            for (int n = 1; n <= MOST_SHORT && off > 0.5; n++) {
                if (n > 1 && (big * n > MOST_LONG || big * n * n > MOST_AREA)) break;
                for (int m = (int) Math.floor(big * n); m <= (int) Math.ceil(big * n); m++) {
                    int along = Math.max(1, Math.min(MOST_LONG, m));
                    int free = ratio >= 1 ? along : n, held = ratio >= 1 ? n : along;
                    int x = down ? held : free, y = down ? free : held;
                    float aspect = (float) x / (float) y;
                    int length = down ? (int) (side / aspect) : (int) (aspect * side);
                    if (Math.abs(length - want) < off) {
                        off = Math.abs(length - want);
                        got = length;
                        bw = x;
                        bh = y;
                    }
                }
            }
            int key = bw << 16 | bh;
            Bitmap b = made.get(key);
            if (b == null) {
                b = Bitmap.createBitmap(bw, bh, Bitmap.Config.ALPHA_8);
                b.setDensity(Bitmap.DENSITY_NONE);
                made.put(key, b);
            }
            return new Shape(b, got);
        }
    }
}
