package app.aprovan.zolvery;

import android.app.Activity;
import com.google.android.play.agesignals.AgeSignalsManagerFactory;

/** Where age answers come from. Release builds always ask Google Play. */
final class AgeSource {
    private AgeSource() {}

    static AgeCheck create(Activity activity) {
        return new AgeCheck(
                AgeSignalsManagerFactory.create(activity.getApplicationContext()),
                activity,
                PlayStore.installed(activity));
    }
}
