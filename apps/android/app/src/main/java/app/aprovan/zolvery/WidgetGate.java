package app.aprovan.zolvery;

import android.content.Context;
import android.os.SystemClock;
import java.util.ArrayList;
import java.util.List;

/**
 * Runs the age check for widgets. A pass lasts in memory for a while and is never stored.
 * Where the check needs a screen, the widget asks the player to open one.
 */
final class WidgetGate {
    static final long LASTS_MS = 30 * 60_000L;

    interface Answer {
        void answer(boolean open);
    }

    private static long until;
    private static final List<Answer> waiting = new ArrayList<>();

    private WidgetGate() {}

    static boolean open() {
        return until > SystemClock.elapsedRealtime();
    }

    static void passed() {
        until = SystemClock.elapsedRealtime() + LASTS_MS;
    }

    static void forget() {
        until = 0;
        waiting.clear();
    }

    /** Call on the main thread. */
    static void ask(Context context, Answer answer) {
        if (open()) {
            answer.answer(true);
            return;
        }
        waiting.add(answer);
        if (waiting.size() > 1) return;
        final long asked = SystemClock.elapsedRealtime();
        AgeSource.create(context.getApplicationContext()).run(o -> {
            WidgetFailure.note("Age check took " + (SystemClock.elapsedRealtime() - asked) + " ms");
            boolean yes = o == AgeCheck.Outcome.PASSED;
            if (yes) passed();
            List<Answer> all = new ArrayList<>(waiting);
            waiting.clear();
            for (Answer a : all) a.answer(yes);
        });
    }
}
