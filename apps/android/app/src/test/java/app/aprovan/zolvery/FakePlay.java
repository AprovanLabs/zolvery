package app.aprovan.zolvery;

import static org.robolectric.Shadows.shadowOf;

import android.os.Looper;
import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.TaskCompletionSource;
import com.google.android.gms.tasks.Tasks;
import com.google.android.play.agesignals.AgeSignalsAccessRequest;
import com.google.android.play.agesignals.AgeSignalsAccessResult;
import com.google.android.play.agesignals.AgeSignalsException;
import com.google.android.play.agesignals.AgeSignalsManager;
import com.google.android.play.agesignals.AgeSignalsRequest;
import com.google.android.play.agesignals.AgeSignalsResult;
import com.google.android.play.agesignals.ApplicableAgeFeaturesRequest;
import com.google.android.play.agesignals.ApplicableAgeFeaturesResult;
import com.google.android.play.agesignals.model.AgeSignalsStatus;
import com.google.android.play.agesignals.model.ApplicableAgeFeature;
import com.google.android.play.agesignals.testing.FakeAgeSignalsManager;
import java.time.Duration;
import java.util.Collections;

/** Google's fake manager, counting calls and able to hold or briefly fail them. */
final class FakePlay implements AgeSignalsManager {
    final FakeAgeSignalsManager fake = new FakeAgeSignalsManager();
    int applies, access, reads;
    /** How many of the next access calls fail with `briefly`. */
    int brief;
    int briefly;
    /** Holds the next applicability answer when set. */
    TaskCompletionSource<ApplicableAgeFeaturesResult> heldApplies;
    TaskCompletionSource<AgeSignalsAccessResult> heldAccess;

    FakePlay() {
        mandatory(true);
        status(AgeSignalsStatus.SHARED);
        range(18, null);
    }

    static ApplicableAgeFeaturesResult features(boolean mandatory) {
        return ApplicableAgeFeaturesResult.builder()
                .setFeatures(mandatory
                        ? Collections.singleton(ApplicableAgeFeature.MANDATORY_SHARING)
                        : Collections.<Integer>emptySet())
                .build();
    }

    FakePlay mandatory(boolean on) {
        fake.setNextApplicableAgeFeaturesResult(features(on));
        return this;
    }

    FakePlay status(Integer s) {
        fake.setNextAgeSignalsAccessResult(
                AgeSignalsAccessResult.builder().setAgeSignalsStatus(s).build());
        return this;
    }

    FakePlay range(Integer lower, Integer upper) {
        return result(AgeSignalsResult.builder().setAgeLower(lower).setAgeUpper(upper));
    }

    FakePlay change(int status) {
        return result(AgeSignalsResult.builder()
                .setAgeLower(13)
                .setAgeUpper(15)
                .setSignificantChangeStatus(status)
                .setInstallId("install-123"));
    }

    FakePlay result(AgeSignalsResult.Builder b) {
        fake.setNextAgeSignalsResult(b.build());
        return this;
    }

    FakePlay appliesFails(int code) {
        fake.setNextApplicableAgeFeaturesException(new AgeSignalsException(code));
        return this;
    }

    FakePlay accessFails(int code) {
        fake.setNextRequestAgeSignalsAccessException(new AgeSignalsException(code));
        return this;
    }

    FakePlay readFails(int code) {
        fake.setNextAgeSignalsException(new AgeSignalsException(code));
        return this;
    }

    @Override
    public Task<ApplicableAgeFeaturesResult> getApplicableAgeFeatures(ApplicableAgeFeaturesRequest r) {
        applies++;
        return heldApplies != null ? heldApplies.getTask() : fake.getApplicableAgeFeatures(r);
    }

    @Override
    public Task<AgeSignalsAccessResult> requestAgeSignalsAccess(AgeSignalsAccessRequest r) {
        access++;
        if (heldAccess != null) return heldAccess.getTask();
        if (brief > 0) {
            brief--;
            return Tasks.forException(new AgeSignalsException(briefly));
        }
        return fake.requestAgeSignalsAccess(r);
    }

    @Override
    public Task<AgeSignalsResult> checkAgeSignals(AgeSignalsRequest r) {
        reads++;
        return fake.checkAgeSignals(r);
    }

    static void idle() {
        shadowOf(Looper.getMainLooper()).idle();
    }

    static void pass(long ms) {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms));
    }
}
