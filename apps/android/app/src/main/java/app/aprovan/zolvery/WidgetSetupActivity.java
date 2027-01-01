package app.aprovan.zolvery;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.content.Context;
import android.os.Bundle;
import android.os.SystemClock;
import java.io.IOException;
import java.util.Arrays;
import org.json.JSONArray;
import org.json.JSONException;

/** Runs the age check a widget can't finish alone, and lets the player choose its game. */
public class WidgetSetupActivity extends Activity {
    private static final String RESUME = "resume";

    private AgeCheck check;
    private AgeScreen screen;
    private AgeCheck.Outcome outcome;
    private int id;
    private boolean away;

    /** With `resume`, the screen closes as soon as the check passes. */
    static Intent intent(Context context, int id, boolean resume) {
        return new Intent(resume ? GameWidget.SHOW : GameWidget.CHOOSE)
                .setClass(context, WidgetSetupActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
                .putExtra(RESUME, resume);
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        id = getIntent().getIntExtra(
                AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        if (id == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish();
            return;
        }
        check = AgeSource.create(this);
        screen = new AgeScreen(this, this::runCheck);
        runCheck();
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (away && outcome != null && outcome != AgeCheck.Outcome.PASSED
                && outcome != AgeCheck.Outcome.TOO_YOUNG) runCheck();
        away = false;
    }

    @Override
    protected void onStop() {
        super.onStop();
        away = true;
    }

    @Override
    protected void onDestroy() {
        if (check != null) check.cancel();
        super.onDestroy();
    }

    private void runCheck() {
        outcome = null;
        screen.waiting();
        check.run(o -> {
            outcome = o;
            if (o != AgeCheck.Outcome.PASSED) {
                WidgetGate.forget();
                screen.show(o);
                return;
            }
            WidgetGate.passed();
            if (getIntent().getBooleanExtra(RESUME, false)) {
                sendBroadcast(GameWidget.intent(this, GameWidget.SHOW, id));
                finish();
            } else {
                list();
            }
        });
    }

    private void list() {
        screen.waiting();
        final WidgetApi api = WidgetApi.of(this);
        GameWidget.worker.execute(() -> {
            final long began = SystemClock.elapsedRealtime();
            try {
                JSONArray games = api.games();
                String[] names = new String[games.length()], slugs = new String[games.length()];
                for (int i = 0; i < names.length; i++) {
                    names[i] = games.getJSONObject(i).getString("name");
                    slugs[i] = games.getJSONObject(i).getString("slug");
                }
                String now = new WidgetStore(this).read(id).optString("slug");
                int at = Math.max(0, Arrays.asList(slugs).indexOf(now));
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    if (names.length == 0) {
                        screen.failed(R.string.widget_none, R.string.age_failed_text);
                        return;
                    }
                    screen.choose(R.string.widget_choose, R.string.widget_choose_text, names, at, i -> {
                        sendBroadcast(GameWidget.intent(this, GameWidget.CHOOSE, id)
                                .putExtra(GameWidget.SLUG, slugs[i]));
                        finish();
                    });
                });
            } catch (IOException | JSONException e) {
                final WidgetBar.Trouble trouble = WidgetFailure.of(
                        getApplicationContext(), "Listing games", e, SystemClock.elapsedRealtime() - began);
                runOnUiThread(() -> {
                    if (!isFinishing() && !isDestroyed())
                        screen.failed(trouble.title, R.string.age_failed_text);
                });
            }
        });
    }
}
