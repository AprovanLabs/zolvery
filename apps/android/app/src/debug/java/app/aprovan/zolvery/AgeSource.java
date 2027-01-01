package app.aprovan.zolvery;

import android.app.Activity;
import android.content.Context;
import com.google.android.play.agesignals.AgeSignalsAccessResult;
import com.google.android.play.agesignals.AgeSignalsException;
import com.google.android.play.agesignals.AgeSignalsManager;
import com.google.android.play.agesignals.AgeSignalsManagerFactory;
import com.google.android.play.agesignals.AgeSignalsResult;
import com.google.android.play.agesignals.ApplicableAgeFeaturesResult;
import com.google.android.play.agesignals.model.AgeRangeSource;
import com.google.android.play.agesignals.model.AgeSignalsErrorCode;
import com.google.android.play.agesignals.model.AgeSignalsStatus;
import com.google.android.play.agesignals.model.ApplicableAgeFeature;
import com.google.android.play.agesignals.model.SignificantChangeStatus;
import com.google.android.play.agesignals.testing.FakeAgeSignalsManager;
import java.util.Collections;

/**
 * Where age answers come from. Debug builds take a fixed answer in the launch intent's `age`
 * extra: an age, `verify`, `pending`, `declined`, `unshared`, or `fail`.
 */
final class AgeSource {
    static final String EXTRA = "age";

    /** Replaces Play in tests, as if Play had installed the app. */
    static AgeSignalsManager given;

    private AgeSource() {}

    /** A check that runs without a screen. */
    static AgeCheck create(Context context) {
        if (given != null) return new AgeCheck(given, null, true);
        return new AgeCheck(
                AgeSignalsManagerFactory.create(context.getApplicationContext()),
                null,
                PlayStore.installed(context));
    }

    static AgeCheck create(Activity activity) {
        if (given != null) return new AgeCheck(given, activity, true);
        String answer = activity.getIntent().getStringExtra(EXTRA);
        if (answer != null) return new AgeCheck(fixed(answer), activity, true);
        return new AgeCheck(
                AgeSignalsManagerFactory.create(activity.getApplicationContext()),
                activity,
                PlayStore.installed(activity));
    }

    private static FakeAgeSignalsManager fixed(String answer) {
        FakeAgeSignalsManager fake = new FakeAgeSignalsManager();
        fake.setNextApplicableAgeFeaturesResult(ApplicableAgeFeaturesResult.builder()
                .setFeatures(Collections.singleton(ApplicableAgeFeature.MANDATORY_SHARING))
                .build());
        AgeSignalsResult.Builder result = AgeSignalsResult.builder()
                .setAgeRangeSource(AgeRangeSource.TIER_B)
                .setAgeLower(AgeCheck.LEAST);
        int status = AgeSignalsStatus.SHARED;
        switch (answer) {
            case "verify":
                status = AgeSignalsStatus.VERIFICATION_REQUIRED;
                break;
            case "unshared":
                status = AgeSignalsStatus.NOT_SHARED;
                break;
            case "pending":
                result.setSignificantChangeStatus(SignificantChangeStatus.PENDING);
                break;
            case "declined":
                result.setSignificantChangeStatus(SignificantChangeStatus.DECLINED);
                break;
            default:
                try {
                    result.setAgeLower(Integer.parseInt(answer));
                } catch (NumberFormatException e) {
                    fake.setNextAgeSignalsException(
                            new AgeSignalsException(AgeSignalsErrorCode.NETWORK_ERROR));
                    fake.setNextAgeSignalsAccessResult(access(status));
                    return fake;
                }
        }
        fake.setNextAgeSignalsAccessResult(access(status));
        fake.setNextAgeSignalsResult(result.build());
        return fake;
    }

    private static AgeSignalsAccessResult access(int status) {
        return AgeSignalsAccessResult.builder().setAgeSignalsStatus(status).build();
    }
}
