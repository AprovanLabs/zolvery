package app.aprovan.zolvery;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.content.Context;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import java.io.IOException;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Runs the age check a widget can't finish alone, lets the player choose its game, and
 * connects widgets to their player's account.
 */
public class WidgetSetupActivity extends Activity {
    private static final String RESUME = "resume";
    private static final String PAIR = "app.aprovan.zolvery.widget.PAIR";
    private static final String ENTRY = "entry", CODE = "code";

    private AgeCheck check;
    private AgeScreen screen;
    private AgeCheck.Outcome outcome;
    private int id;
    private boolean away;
    private WidgetPicker picker;
    private View cover;
    private String entry, code;

    /** With `resume`, the screen closes as soon as the check passes. */
    static Intent intent(Context context, int id, boolean resume) {
        return new Intent(resume ? GameWidget.SHOW : GameWidget.CHOOSE)
                .setClass(context, WidgetSetupActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
                .putExtra(RESUME, resume);
    }

    /** Asks the player, in the browser, to let widgets show `entry`. */
    static Intent pair(Context context, int id, String entry) {
        return intent(context, id, false).setAction(PAIR).putExtra(ENTRY, entry);
    }

    /** Collects the key the player approved. */
    static Intent claim(Context context, int id, String entry, String code) {
        return pair(context, id, entry).putExtra(CODE, code);
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        id = getIntent().getIntExtra(
                AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        if (PAIR.equals(getIntent().getAction())) {
            entry = getIntent().getStringExtra(ENTRY);
            code = getIntent().getStringExtra(CODE);
        }
        if (id == AppWidgetManager.INVALID_APPWIDGET_ID && !WidgetKey.isEntry(entry)) {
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
        close();
        super.onDestroy();
    }

    private void runCheck() {
        outcome = null;
        close();
        screen.waiting();
        check.run(o -> {
            outcome = o;
            if (o != AgeCheck.Outcome.PASSED) {
                WidgetGate.forget();
                screen.show(o);
                return;
            }
            WidgetGate.passed();
            if (code != null) {
                collect();
            } else if (entry != null) {
                ask();
            } else if (getIntent().getBooleanExtra(RESUME, false)) {
                sendBroadcast(GameWidget.intent(this, GameWidget.SHOW, id));
                finish();
            } else {
                list();
            }
        });
    }

    private void list() {
        close();
        String now = new WidgetStore(this).read(id).optString("slug", null);
        try {
            picker = new WidgetPicker(this, now, new WidgetPicker.Host() {
                @Override
                public void shown() {
                    cover.setVisibility(View.GONE);
                }

                @Override
                public void chosen(String slug) {
                    if (WidgetKey.isEntry(slug) && WidgetKey.held(WidgetSetupActivity.this) == null) {
                        entry = slug;
                        ask();
                    } else {
                        choose(slug);
                    }
                }

                @Override
                public void failed(WidgetBar.Trouble trouble) {
                    close();
                    if (!isFinishing() && !isDestroyed())
                        screen.failed(trouble.title, R.string.age_failed_text);
                }
            });
        } catch (RuntimeException e) {
            // The device's WebView is missing or being updated.
            WidgetFailure.warn("Couldn't open the picker", e);
            screen.failed(R.string.widget_offline, R.string.age_failed_text);
            return;
        }
        cover = screen.page(picker.view);
    }

    private void choose(String slug) {
        sendBroadcast(GameWidget.intent(this, GameWidget.CHOOSE, id).putExtra(GameWidget.SLUG, slug));
        finish();
    }

    private void ask() {
        startActivity(LauncherActivity.opening(this, WidgetKey.begin(this, id, entry)));
        finish();
    }

    private void collect() {
        final String once = code;
        code = null;
        getIntent().removeExtra(CODE);
        final WidgetKey.Pending p = WidgetKey.pending(this);
        if (p == null) {
            screen.failed(R.string.widget_unpaired, R.string.widget_unpaired_hint);
            return;
        }
        WidgetKey.end(this);
        final Context app = getApplicationContext();
        final long began = SystemClock.elapsedRealtime();
        GameWidget.later(() -> {
            Exception failed = null;
            try {
                JSONObject got = WidgetApi.of(app).claim(once, p.verifier);
                String key = got.getString("key");
                if (!WidgetKey.isSecret(key)) throw new JSONException("Bad key");
                WidgetKey.keep(app, key, got.getLong("expires"));
            } catch (IOException | JSONException | RuntimeException e) {
                failed = e;
            }
            final Exception e = failed;
            final WidgetBar.Trouble trouble = e == null ? null
                    : WidgetFailure.of(app, "Pairing", e, SystemClock.elapsedRealtime() - began);
            if (e == null) {
                // Chosen here, so that it holds even if this screen has gone.
                if (id == AppWidgetManager.INVALID_APPWIDGET_ID) id = any(app);
                if (id != AppWidgetManager.INVALID_APPWIDGET_ID)
                    app.sendBroadcast(GameWidget.intent(app, GameWidget.CHOOSE, id)
                            .putExtra(GameWidget.SLUG, p.entry));
                GameWidget.rekeyed(app);
            }
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                if (trouble != null) {
                    boolean refused = WidgetApi.refuses(e) || trouble == WidgetBar.Trouble.STOPPED;
                    screen.failed(R.string.widget_unpaired,
                            refused ? R.string.widget_unpaired_hint : trouble.title);
                } else if (id == AppWidgetManager.INVALID_APPWIDGET_ID) {
                    screen.told(R.string.widget_paired, R.string.widget_paired_hint);
                } else {
                    finish();
                }
            });
        });
    }

    /** The widget to use when pairing began in the app: one showing an entry, else the first. */
    private static int any(Context app) {
        int[] ids = AppWidgetManager.getInstance(app)
                .getAppWidgetIds(new ComponentName(app, GameWidget.class));
        WidgetStore store = new WidgetStore(app);
        for (int id : ids) if (WidgetKey.isEntry(store.read(id).optString("slug"))) return id;
        return ids.length > 0 ? ids[0] : AppWidgetManager.INVALID_APPWIDGET_ID;
    }

    private void close() {
        if (picker != null) picker.close();
        picker = null;
    }
}
