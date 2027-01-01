package app.aprovan.zolvery;

import static app.aprovan.zolvery.AgeCheck.Outcome.*;
import static app.aprovan.zolvery.FakePlay.idle;
import static app.aprovan.zolvery.FakePlay.pass;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import android.app.Activity;
import app.aprovan.zolvery.AgeCheck.Outcome;
import com.google.android.gms.tasks.TaskCompletionSource;
import com.google.android.play.agesignals.AgeSignalsResult;
import com.google.android.play.agesignals.model.AgeRangeSource;
import com.google.android.play.agesignals.model.AgeSignalsErrorCode;
import com.google.android.play.agesignals.model.AgeSignalsStatus;
import com.google.android.play.agesignals.model.SignificantChangeStatus;
import com.google.android.play.agesignals.testing.FakeAgeSignalsManager;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class AgeCheckTest {
    private final FakePlay play = new FakePlay();
    private final Activity activity = Robolectric.buildActivity(Activity.class).setup().get();
    private Outcome got;
    private int answers;

    private AgeCheck start(boolean fromPlay) {
        got = null;
        AgeCheck check = new AgeCheck(play, activity, fromPlay);
        check.run(o -> {
            got = o;
            answers++;
        });
        idle();
        return check;
    }

    private Outcome run() {
        start(true);
        pass(5_000);
        return got;
    }

    private Outcome range(Integer lower, Integer upper) {
        play.range(lower, upper);
        return run();
    }

    private Outcome status(Integer s) {
        play.status(s);
        return run();
    }

    private Outcome change(int s) {
        play.change(s);
        return run();
    }

    private Outcome accessFails(int code) {
        play.accessFails(code);
        return run();
    }

    @Test
    public void asksNothingWhereSharingIsOptional() {
        play.mandatory(false).range(0, 12);
        assertEquals(PASSED, run());
        assertEquals(1, play.applies);
        assertEquals(0, play.access);
    }

    @Test
    public void blocksRangesUnderThirteen() {
        assertEquals(TOO_YOUNG, range(0, 12));
        assertEquals(TOO_YOUNG, range(12, 14));
        assertEquals(TOO_YOUNG, range(null, 12));
        assertEquals(PASSED, range(13, 15));
        assertEquals(PASSED, range(16, 17));
        assertEquals(PASSED, range(18, null));
    }

    @Test
    public void judgesEverySourceAlike() {
        for (int source : new int[] {
            AgeRangeSource.TIER_A, AgeRangeSource.TIER_B, AgeRangeSource.TIER_C,
            AgeRangeSource.TIER_D, 99
        }) {
            play.result(AgeSignalsResult.builder().setAgeRangeSource(source).setAgeLower(0));
            assertEquals(TOO_YOUNG, run());
            play.result(AgeSignalsResult.builder().setAgeRangeSource(source).setAgeLower(16));
            assertEquals(PASSED, run());
        }
    }

    @Test
    public void sendsUnverifiedPlayersToTheStore() {
        assertEquals(VERIFY, status(AgeSignalsStatus.VERIFICATION_REQUIRED));
        assertEquals(0, play.reads);
    }

    @Test
    public void letsThroughWhenNothingIsShared() {
        assertEquals(PASSED, status(AgeSignalsStatus.NOT_SHARED));
        assertEquals(PASSED, status(AgeSignalsStatus.UNSPECIFIED));
        assertEquals(PASSED, status(null));
        assertEquals(PASSED, status(99));
        assertEquals(0, play.reads);
        play.status(AgeSignalsStatus.SHARED);
        assertEquals(PASSED, range(null, null));
    }

    @Test
    public void holdsBackUntilAChangeIsApproved() {
        assertEquals(PENDING, change(SignificantChangeStatus.PENDING));
        assertEquals(DECLINED, change(SignificantChangeStatus.DECLINED));
        assertEquals(PASSED, change(SignificantChangeStatus.APPROVED));
        assertEquals(PASSED, change(SignificantChangeStatus.UNSPECIFIED));
        play.result(AgeSignalsResult.builder()
                .setAgeLower(0)
                .setSignificantChangeStatus(SignificantChangeStatus.PENDING));
        assertEquals(TOO_YOUNG, run());
    }

    @Test
    public void retriesBriefFailures() {
        play.brief = AgeCheck.RETRIES;
        play.briefly = AgeSignalsErrorCode.NETWORK_ERROR;
        play.range(0, 12);
        start(true);
        assertNull(got);
        pass(5_000);
        assertEquals(TOO_YOUNG, got);
        assertEquals(AgeCheck.RETRIES + 1, play.access);
    }

    @Test
    public void stopsWhenARequiredCheckFails() {
        assertEquals(FAILED, accessFails(AgeSignalsErrorCode.NETWORK_ERROR));
        assertEquals(AgeCheck.RETRIES + 1, play.access);
        assertEquals(FAILED, accessFails(AgeSignalsErrorCode.INTERNAL_ERROR));
        assertEquals(FAILED, accessFails(-55));
        assertEquals(STORE, accessFails(AgeSignalsErrorCode.PLAY_STORE_VERSION_OUTDATED));
        assertEquals(STORE, accessFails(AgeSignalsErrorCode.API_NOT_AVAILABLE));
        assertEquals(SERVICES, accessFails(AgeSignalsErrorCode.PLAY_SERVICES_NOT_FOUND));
        assertEquals(UPDATE, accessFails(AgeSignalsErrorCode.SDK_VERSION_OUTDATED));
        play.status(AgeSignalsStatus.SHARED).readFails(AgeSignalsErrorCode.CLIENT_TRANSIENT_ERROR);
        assertEquals(FAILED, run());
    }

    @Test
    public void givesUpOnASilentStore() {
        play.heldAccess = new TaskCompletionSource<>();
        start(true);
        assertNull(got);
        pass(AgeCheck.ANSWER_MS);
        assertEquals(FAILED, got);
        play.heldAccess.setResult(null);
        idle();
        assertEquals(1, answers);
    }

    @Test
    public void goesOnWhenPlayCannotSayWhetherItApplies() {
        play.appliesFails(AgeSignalsErrorCode.NETWORK_ERROR);
        assertEquals(PASSED, run());
        play.heldApplies = new TaskCompletionSource<>();
        start(true);
        assertNull(got);
        pass(AgeCheck.APPLIES_MS);
        assertEquals(PASSED, got);
    }

    @Test
    public void keepsCheckingOnceItApplies() {
        play.accessFails(AgeSignalsErrorCode.NETWORK_ERROR);
        AgeCheck check = start(true);
        pass(5_000);
        assertEquals(FAILED, got);
        play.appliesFails(AgeSignalsErrorCode.NETWORK_ERROR);
        check.run(o -> got = o);
        pass(5_000);
        assertEquals(FAILED, got);
        play.status(AgeSignalsStatus.SHARED);
        check.run(o -> got = o);
        idle();
        assertEquals(PASSED, got);
        assertEquals(1, play.applies);
    }

    @Test
    public void letsSideloadedBuildsThrough() {
        play.appliesFails(AgeSignalsErrorCode.APP_NOT_OWNED);
        start(false);
        assertEquals(PASSED, got);
        play.mandatory(true).accessFails(AgeSignalsErrorCode.NETWORK_ERROR);
        start(false);
        pass(5_000);
        assertEquals(PASSED, got);
        assertEquals(PASSED, accessFails(AgeSignalsErrorCode.APP_NOT_OWNED));
        assertEquals(PASSED, accessFails(AgeSignalsErrorCode.DEVICE_NOT_SUPPORTED));
    }

    @Test
    public void stillChecksSideloadedBuildsOfLicenseTesters() {
        play.range(0, 12);
        start(false);
        assertEquals(TOO_YOUNG, got);
    }

    @Test
    public void survivesUnexpectedErrors() {
        new AgeCheck(new FakeAgeSignalsManager(), activity, true).run(o -> got = o);
        pass(5_000);
        assertEquals(PASSED, got);
    }

    @Test
    public void dropsAnswersAfterCancel() {
        play.heldApplies = new TaskCompletionSource<>();
        AgeCheck check = start(true);
        check.cancel();
        play.heldApplies.setResult(FakePlay.features(false));
        pass(AgeCheck.APPLIES_MS);
        assertNull(got);
    }
}
