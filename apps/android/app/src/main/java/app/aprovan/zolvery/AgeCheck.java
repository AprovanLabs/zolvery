package app.aprovan.zolvery;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import com.google.android.gms.tasks.OnSuccessListener;
import com.google.android.gms.tasks.Task;
import com.google.android.play.agesignals.AgeSignalsAccessRequest;
import com.google.android.play.agesignals.AgeSignalsException;
import com.google.android.play.agesignals.AgeSignalsManager;
import com.google.android.play.agesignals.AgeSignalsRequest;
import com.google.android.play.agesignals.AgeSignalsResult;
import com.google.android.play.agesignals.ApplicableAgeFeaturesRequest;
import com.google.android.play.agesignals.model.AgeSignalsErrorCode;
import com.google.android.play.agesignals.model.AgeSignalsStatus;
import com.google.android.play.agesignals.model.ApplicableAgeFeature;
import com.google.android.play.agesignals.model.SignificantChangeStatus;
import java.util.Set;
import java.util.concurrent.Callable;

/**
 * Zolvery is for players 13 and older. Where the law has Google Play share an age range, this
 * asks for one before the site opens. The range lives only inside {@link #judge}: nothing here
 * stores, logs, or sends it, and the install id is never read.
 */
final class AgeCheck {
    static final int LEAST = 13;
    static final long APPLIES_MS = 8_000;
    static final long ANSWER_MS = 15_000;
    static final long RETRY_MS = 500;
    static final int RETRIES = 2;

    enum Outcome {
        PASSED,
        TOO_YOUNG,
        /** The player has to verify their age in the Play Store. */
        VERIFY,
        /** A parent hasn't answered about a significant change. */
        PENDING,
        /** A parent refused a significant change. */
        DECLINED,
        FAILED,
        /** The Play Store is missing or too old. */
        STORE,
        /** Google Play services is missing or too old. */
        SERVICES,
        /** This build's library is no longer supported. */
        UPDATE,
        /** The check applies and needs a screen to go on. Only a check without one says this. */
        ASK
    }

    interface Done {
        void done(Outcome outcome);
    }

    private interface Failed {
        void failed(int code);
    }

    private final AgeSignalsManager manager;
    private final Activity activity;
    private final boolean fromPlay;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Done done;
    /** Changes with every call and every run, so late answers are dropped. */
    private int turn;
    /** Play has said the check applies. Trying again can't skip it. */
    private boolean applies;

    /** Without an `activity`, as in a widget, the check stops at {@link Outcome#ASK}. */
    AgeCheck(AgeSignalsManager manager, Activity activity, boolean fromPlay) {
        this.manager = manager;
        this.activity = activity;
        this.fromPlay = fromPlay;
    }

    void run(Done done) {
        cancel();
        this.done = done;
        if (applies) {
            access();
            return;
        }
        // When Play can't say whether the check applies, as it may offline, play goes on.
        // Holding everyone back would shut out players the check was never meant for.
        ask(
                () -> manager.getApplicableAgeFeatures(
                        ApplicableAgeFeaturesRequest.builder().build()),
                APPLIES_MS,
                1,
                result -> {
                    Set<Integer> features = result == null ? null : result.features();
                    if (features != null && features.contains(ApplicableAgeFeature.MANDATORY_SHARING)) {
                        applies = true;
                        access();
                    } else {
                        settle(Outcome.PASSED);
                    }
                },
                code -> {
                    Log.w("ZolveryAge", "Play didn't say whether the check applies: " + code);
                    settle(Outcome.PASSED);
                });
    }

    void cancel() {
        turn++;
        done = null;
        handler.removeCallbacksAndMessages(null);
    }

    private void access() {
        if (activity == null) {
            settle(Outcome.ASK);
            return;
        }
        ask(
                () -> manager.requestAgeSignalsAccess(
                        AgeSignalsAccessRequest.builder().setActivity(activity).build()),
                ANSWER_MS,
                RETRIES,
                result -> {
                    Integer status = result == null ? null : result.ageSignalsStatus();
                    if (is(status, AgeSignalsStatus.SHARED)) read();
                    else if (is(status, AgeSignalsStatus.VERIFICATION_REQUIRED)) settle(Outcome.VERIFY);
                    // Not shared, or a status this build doesn't know.
                    else settle(Outcome.PASSED);
                },
                this::fail);
    }

    private void read() {
        ask(
                () -> manager.checkAgeSignals(AgeSignalsRequest.builder().build()),
                ANSWER_MS,
                RETRIES,
                result -> settle(result == null ? Outcome.PASSED : judge(result)),
                this::fail);
    }

    static Outcome judge(AgeSignalsResult result) {
        Integer lower = result.ageLower();
        // Play may use bands of its own, so only the lower bound counts. A range without one
        // starts at birth. No bounds at all means nothing was shared.
        if (lower == null ? result.ageUpper() != null : lower < LEAST) return Outcome.TOO_YOUNG;
        Integer change = result.significantChangeStatus();
        if (is(change, SignificantChangeStatus.PENDING)) return Outcome.PENDING;
        if (is(change, SignificantChangeStatus.DECLINED)) return Outcome.DECLINED;
        return Outcome.PASSED;
    }

    private void fail(int code) {
        // Play answers only for apps it installed. Test builds installed by hand go on.
        if (!fromPlay
                || code == AgeSignalsErrorCode.APP_NOT_OWNED
                || code == AgeSignalsErrorCode.DEVICE_NOT_SUPPORTED) {
            settle(Outcome.PASSED);
            return;
        }
        switch (code) {
            case AgeSignalsErrorCode.API_NOT_AVAILABLE:
            case AgeSignalsErrorCode.PLAY_STORE_NOT_FOUND:
            case AgeSignalsErrorCode.PLAY_STORE_VERSION_OUTDATED:
                settle(Outcome.STORE);
                break;
            case AgeSignalsErrorCode.PLAY_SERVICES_NOT_FOUND:
            case AgeSignalsErrorCode.PLAY_SERVICES_VERSION_OUTDATED:
                settle(Outcome.SERVICES);
                break;
            case AgeSignalsErrorCode.SDK_VERSION_OUTDATED:
                settle(Outcome.UPDATE);
                break;
            default:
                settle(Outcome.FAILED);
        }
    }

    private void settle(Outcome outcome) {
        Done d = done;
        cancel();
        if (d != null) d.done(outcome);
    }

    private <T> void ask(
            Callable<Task<T>> call, long limit, int retries, OnSuccessListener<T> then, Failed failed) {
        final int mine = ++turn;
        handler.postDelayed(
                () -> {
                    if (mine != turn) return;
                    turn++;
                    failed.failed(AgeSignalsErrorCode.CLIENT_TRANSIENT_ERROR);
                },
                limit);
        Task<T> task;
        try {
            task = call.call();
        } catch (Exception e) {
            handler.removeCallbacksAndMessages(null);
            turn++;
            failed.failed(codeOf(e));
            return;
        }
        task.addOnCompleteListener(
                t -> {
                    if (mine != turn) return;
                    turn++;
                    handler.removeCallbacksAndMessages(null);
                    if (t.isSuccessful()) {
                        then.onSuccess(t.getResult());
                        return;
                    }
                    int code = codeOf(t.getException());
                    if (retries > 0 && passes(code)) {
                        final int waiting = turn;
                        handler.postDelayed(
                                () -> {
                                    if (waiting == turn) ask(call, limit, retries - 1, then, failed);
                                },
                                RETRY_MS << (RETRIES - retries));
                    } else {
                        failed.failed(code);
                    }
                });
    }

    private static boolean passes(int code) {
        return code == AgeSignalsErrorCode.NETWORK_ERROR
                || code == AgeSignalsErrorCode.CANNOT_BIND_TO_SERVICE
                || code == AgeSignalsErrorCode.CLIENT_TRANSIENT_ERROR
                || code == AgeSignalsErrorCode.INTERNAL_ERROR;
    }

    private static int codeOf(Exception e) {
        return e instanceof AgeSignalsException
                ? ((AgeSignalsException) e).getErrorCode()
                : AgeSignalsErrorCode.INTERNAL_ERROR;
    }

    private static boolean is(Integer value, int expected) {
        return value != null && value == expected;
    }
}
