package app.aprovan.zolvery;

import android.content.Context;
import java.util.Arrays;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/** What the bar under the board shows: both sides and a few words between them. */
final class WidgetBar {
    static final int ACTIVE = 0, WAITING = 1, PLAIN = 2;
    private static final int NONE = -1, MOST_SIDES = 4;
    private static final List<String> STOCK = Arrays.asList(
            "Your turn", "Choose where to move", "Computer is thinking…", "No moves left");

    static final class Side {
        final int seat, look;
        /** A base64 PNG, or null for a plain disc. */
        final String piece;
        final boolean crown;
        final String score;

        Side(int seat, String piece, int look, boolean crown, String score) {
            this.seat = seat;
            this.piece = piece;
            this.look = look;
            this.crown = crown;
            this.score = score;
        }
    }

    /** Why a request failed. */
    enum Trouble {
        OFFLINE(R.string.widget_short_offline, R.string.widget_is_offline, R.drawable.widget_offline, true),
        UNREACHABLE(R.string.widget_short_unreachable, R.string.widget_offline, R.drawable.widget_alert, false),
        BUSY(R.string.widget_short_busy, R.string.widget_busy, R.drawable.widget_busy, false),
        STOPPED(R.string.widget_short_stopped, R.string.widget_stopped, R.drawable.widget_alert, false),
        BATTERY(R.string.widget_short_battery, R.string.widget_battery, R.string.widget_battery_hint,
                R.drawable.widget_battery),
        DATA(R.string.widget_short_data, R.string.widget_data, R.string.widget_data_hint,
                R.drawable.widget_data),
        RESTRICTED(R.string.widget_short_restricted, R.string.widget_restricted,
                R.string.widget_restricted_hint, R.drawable.widget_battery),
        /** Android withholds the network for a reason the app can't name, such as app standby. */
        BLOCKED(R.string.widget_short_unreachable, R.string.widget_offline, R.drawable.widget_alert, true);

        final int brief, title, hint, icon;
        /** The widget recovers by itself once the app may use the network again. */
        final boolean waits;

        Trouble(int brief, int title, int icon, boolean waits) {
            this(brief, title, R.string.widget_retry, icon, waits);
        }

        Trouble(int brief, int title, int hint, int icon) {
            this(brief, title, hint, icon, true);
        }

        Trouble(int brief, int title, int hint, int icon, boolean waits) {
            this.brief = brief;
            this.title = title;
            this.hint = hint;
            this.icon = icon;
            this.waits = waits;
        }
    }

    final Side me;
    /** Null in a game for one player. */
    final Side them;
    final boolean scored;
    /** Null while the computer thinks. */
    final String words;
    /** True for a note or a result, false for the game's name. */
    final boolean strong;

    private final JSONArray pieces, scores;
    private final int lit, winner;
    private final boolean over;

    /** The bar for picture `p`, which is `state` or, with `before`, the moment ahead of the answer. */
    WidgetBar(Context c, JSONObject state, JSONObject p, boolean before) {
        pieces = state.optJSONArray("pieces");
        int sides = pieces == null ? 2 : Math.max(1, Math.min(MOST_SIDES, pieces.length()));
        over = p.optBoolean("over");
        int up = NONE, won = NONE;
        String note = null;
        if (pieces != null) {
            up = index(p, "up", sides);
            won = index(p, "winner", sides);
            note = text(p.opt("note"));
        } else {
            // An older server, or a game kept from before it sent these fields.
            String said = p.optString("status");
            JSONArray taps = p.optJSONArray("taps");
            if (over) {
                if (p.optBoolean("won") && !said.startsWith("You won together")) won = 0;
                else if (said.startsWith("Computer won")) won = 1;
                else if (!said.startsWith("It's a draw")) note = text(said);
            } else if (before || said.equals("Computer is thinking…")) {
                up = 1;
            } else {
                String rest = said.startsWith("Your turn · ") ? said.substring(12) : said;
                if (!STOCK.contains(rest)) note = text(rest);
                if ((taps != null && taps.length() > 0) || p.optBoolean("holding")) up = 0;
            }
        }
        winner = over ? won : NONE;
        lit = over ? winner : up;
        JSONArray s = pieces == null ? null : p.optJSONArray("scores");
        scores = s != null && s.length() > 0 ? s : null;
        scored = scores != null;
        me = side(0);
        them = sides > 1 ? side(lit > 0 ? lit : 1) : null;

        JSONObject game = state.optJSONObject("game");
        String name = game == null ? "" : game.optString("name");
        String result = over ? text(p.opt("result")) : null;
        String title = text(p.opt("title"));
        boolean live = refreshes(state);
        if (result != null) {
            words = result;
            strong = true;
        } else if (live && !over) {
            // A wait of hours shows words. Only the moment after a tap shows dots.
            boolean dots = before && lit > 0;
            words = dots ? null : note != null ? note : title != null ? title : name;
            strong = dots || note != null;
        } else if (!over && title != null && note == null && !before && lit <= 0) {
            words = title;
            strong = false;
        } else if (over) {
            strong = true;
            if (winner == 0) words = c.getString(R.string.widget_you_won);
            else if (winner > 0) words = c.getString(R.string.widget_computer_won);
            else words = note != null ? note : c.getString(R.string.widget_draw);
        } else if (lit == 0) {
            words = note != null ? note : name;
            strong = note != null;
        } else if (lit > 0) {
            words = null;
            strong = true;
        } else {
            words = note != null ? note : c.getString(R.string.widget_stuck);
            strong = true;
        }
    }

    /** Whether an answer can change without a tap. */
    static boolean refreshes(JSONObject state) {
        return state != null && state.opt("refresh") instanceof Number;
    }

    private Side side(int seat) {
        int look = lit == seat ? ACTIVE : over && winner == NONE ? PLAIN : WAITING;
        Object score = scores == null ? null : scores.opt(seat);
        String shown = null;
        if (score instanceof Number) {
            double n = ((Number) score).doubleValue();
            shown = n == Math.rint(n) ? String.valueOf((long) n) : String.valueOf(n);
        }
        return new Side(seat, pieces == null ? null : text(pieces.opt(seat)), look, winner == seat, shown);
    }

    private static int index(JSONObject p, String key, int sides) {
        Object v = p.opt(key);
        if (!(v instanceof Number)) return NONE;
        int n = ((Number) v).intValue();
        return n >= 0 && n < sides ? n : NONE;
    }

    static String text(Object v) {
        return v instanceof String && !((String) v).trim().isEmpty() ? (String) v : null;
    }
}
