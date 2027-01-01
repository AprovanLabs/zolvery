package app.aprovan.zolvery;

import android.app.Activity;
import android.content.Context;
import com.google.android.play.agesignals.AgeSignalsManagerFactory;

/** Where age answers come from. Release builds always ask Google Play. */
final class AgeSource {
    private AgeSource() {}

    /** A check that runs without a screen. */
    static AgeCheck create(Context context) {
        return new AgeCheck(
                AgeSignalsManagerFactory.create(context.getApplicationContext()),
                null,
                PlayStore.installed(context));
    }

    static AgeCheck create(Activity activity) {
        return new AgeCheck(
                AgeSignalsManagerFactory.create(activity.getApplicationContext()),
                activity,
                PlayStore.installed(activity));
    }
}
