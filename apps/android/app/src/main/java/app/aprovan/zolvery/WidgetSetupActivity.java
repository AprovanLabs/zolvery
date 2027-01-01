package app.aprovan.zolvery;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.content.Context;
import android.os.Bundle;
import android.view.View;

/** Runs the age check a widget can't finish alone, and lets the player choose its game. */
public class WidgetSetupActivity extends Activity {
    private static final String RESUME = "resume";

    private AgeCheck check;
    private AgeScreen screen;
    private AgeCheck.Outcome outcome;
    private int id;
    private boolean away;
    private WidgetPicker picker;
    private View cover;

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
            if (getIntent().getBooleanExtra(RESUME, false)) {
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
                    sendBroadcast(GameWidget.intent(WidgetSetupActivity.this, GameWidget.CHOOSE, id)
                            .putExtra(GameWidget.SLUG, slug));
                    finish();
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

    private void close() {
        if (picker != null) picker.close();
        picker = null;
    }
}
