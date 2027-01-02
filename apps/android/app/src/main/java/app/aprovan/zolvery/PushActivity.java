package app.aprovan.zolvery;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.Settings;
import org.json.JSONObject;

/**
 * Turns notifications on over the page that asked for them: checks the age and the approval,
 * asks Android for permission, and links this device. Closes by itself.
 */
public class PushActivity extends Activity {
    private static final String CODE = "code";
    static final int ASK = 1, SETTINGS = 2;
    /** No one answers a question about permission this fast. */
    static final long AT_ONCE_MS = 1000;
    /** Remembers that Android has been asked for permission here. */
    private static final String ASKED = "asked";

    private Context app;
    private String code;
    private AgeCheck check;
    private JSONObject client;
    private long asked;
    private boolean settled, askedBefore, explained;

    static Intent intent(Context c, String code) {
        return new Intent().setClass(c, PushActivity.class).putExtra(CODE, code);
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        app = getApplicationContext();
        code = getIntent().getStringExtra(CODE);
        if (!WidgetKey.isSecret(code)) {
            settled = true;
            finish();
            return;
        }
        if (WidgetGate.open()) {
            begin();
            return;
        }
        check = AgeSource.create(this);
        check.run(o -> {
            if (o == AgeCheck.Outcome.PASSED) {
                WidgetGate.passed();
                begin();
            } else {
                refuse(Push.DECLINED);
            }
        });
    }

    @Override
    protected void onDestroy() {
        if (check != null) check.cancel();
        // Left without an answer, so the page stops waiting.
        if (!settled && isFinishing()) refuse(Push.DECLINED);
        super.onDestroy();
    }

    private boolean gone() {
        return isFinishing() || isDestroyed();
    }

    private void begin() {
        Push.later(() -> {
            JSONObject found = null;
            try {
                found = Push.check(app, code);
            } catch (Exception e) {
                WidgetFailure.warn("Couldn't check an approval", e);
            }
            final JSONObject got = found;
            runOnUiThread(() -> {
                if (gone()) return;
                if (got == null) {
                    refuse(Push.FAILED);
                    return;
                }
                client = got;
                ask();
            });
        });
    }

    private void ask() {
        if (Alerts.allowed(this)) {
            collect();
        } else if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                        != PackageManager.PERMISSION_GRANTED) {
            SharedPreferences kept = getSharedPreferences("push-asked", MODE_PRIVATE);
            askedBefore = kept.getBoolean(ASKED, false);
            kept.edit().putBoolean(ASKED, true).apply();
            explained = shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS);
            asked = SystemClock.elapsedRealtime();
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, ASK);
        } else {
            offerSettings();
        }
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        if (request != ASK) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            ask();
        } else if (results.length > 0 && !explained
                && !shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)
                && (askedBefore || SystemClock.elapsedRealtime() - asked < AT_ONCE_MS)) {
            // Android no longer asks. It says so only by refusing without a reason, which
            // is also how a first question ends when waved away.
            offerSettings();
        } else {
            refuse(Push.DECLINED);
        }
    }

    private void offerSettings() {
        new AlertDialog.Builder(this, android.R.style.Theme_Material_Light_Dialog_Alert)
                .setTitle(R.string.alerts_off_title)
                .setMessage(R.string.alerts_off_text)
                .setPositiveButton(R.string.alerts_settings, (d, w) -> openSettings())
                .setNegativeButton(R.string.alerts_later, (d, w) -> refuse(Push.DECLINED))
                .setOnCancelListener(d -> refuse(Push.DECLINED))
                .show();
    }

    private void openSettings() {
        Intent to = Build.VERSION.SDK_INT >= 26
                ? new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())
                : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.fromParts("package", getPackageName(), null));
        try {
            startActivityForResult(to, SETTINGS);
        } catch (ActivityNotFoundException e) {
            refuse(Push.DECLINED);
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != SETTINGS) return;
        if (Alerts.allowed(this)) collect();
        else refuse(Push.DECLINED);
    }

    private void collect() {
        settled = true;
        final JSONObject with = client;
        Push.later(() -> {
            Push.collect(app, code, with);
            runOnUiThread(this::finish);
        });
    }

    private void refuse(String why) {
        if (settled) return;
        settled = true;
        Push.later(() -> {
            Push.refuse(app, code, why);
            runOnUiThread(this::finish);
        });
    }
}
