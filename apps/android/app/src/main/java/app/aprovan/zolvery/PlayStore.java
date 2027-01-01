package app.aprovan.zolvery;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;

/** The Play Store on this device. */
final class PlayStore {
    static final String PACKAGE = "com.android.vending";
    static final String SERVICES = "com.google.android.gms";

    private PlayStore() {}

    /** Whether Google Play installed this copy of the app. */
    @SuppressWarnings("deprecation")
    static boolean installed(Context context) {
        PackageManager pm = context.getPackageManager();
        try {
            String by = Build.VERSION.SDK_INT >= 30
                    ? pm.getInstallSourceInfo(context.getPackageName()).getInstallingPackageName()
                    : pm.getInstallerPackageName(context.getPackageName());
            return PACKAGE.equals(by);
        } catch (PackageManager.NameNotFoundException | RuntimeException e) {
            return false;
        }
    }

    /** Opens the store's front page, where it asks players to verify their age. */
    static boolean open(Activity from) {
        Intent home = from.getPackageManager().getLaunchIntentForPackage(PACKAGE);
        return (home != null && start(from, home)) || show(from, from.getPackageName());
    }

    /** Opens an app's page in the store. */
    static boolean show(Activity from, String app) {
        Intent page = new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + app));
        return start(from, page.setPackage(PACKAGE));
    }

    private static boolean start(Activity from, Intent intent) {
        try {
            from.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return false;
        }
    }
}
