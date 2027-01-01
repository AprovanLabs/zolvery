package app.aprovan.zolvery;

import android.app.ActivityManager;
import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.os.PowerManager;
import android.util.Log;
import java.io.IOException;
import org.json.JSONException;

/** Works out why a widget's request failed, and logs it. */
final class WidgetFailure {
    static final String TAG = "ZolveryWidget";

    private WidgetFailure() {}

    /** What `e` means for the player after `ms` of trying. */
    static WidgetBar.Trouble of(Context context, String what, Exception e, long ms) {
        PowerManager power = context.getSystemService(PowerManager.class);
        ActivityManager apps = context.getSystemService(ActivityManager.class);
        boolean reachable = reachable(context);
        NetworkCapabilities any = connected(context);
        boolean saver = power != null && power.isPowerSaveMode();
        boolean data = any != null && savesData(context, any);
        boolean restricted = Build.VERSION.SDK_INT >= 28 && apps != null && apps.isBackgroundRestricted();

        WidgetBar.Trouble trouble;
        if (e instanceof WidgetApi.Refused) {
            int status = ((WidgetApi.Refused) e).status;
            if (status == 429 || status == 503) trouble = WidgetBar.Trouble.BUSY;
            else trouble = status >= 400 && status < 500 ? WidgetBar.Trouble.STOPPED : WidgetBar.Trouble.UNREACHABLE;
        } else if (!(e instanceof IOException)) {
            trouble = WidgetBar.Trouble.STOPPED;
        } else if (reachable) {
            trouble = WidgetBar.Trouble.UNREACHABLE;
        } else if (any == null) {
            trouble = WidgetBar.Trouble.OFFLINE;
        } else if (data) {
            // The one an expedited job can't get past comes first.
            trouble = WidgetBar.Trouble.DATA;
        } else if (restricted) {
            trouble = WidgetBar.Trouble.RESTRICTED;
        } else if (saver) {
            trouble = WidgetBar.Trouble.BATTERY;
        } else {
            trouble = WidgetBar.Trouble.BLOCKED;
        }
        warn(what + " failed after " + ms + " ms as " + trouble
                + " [job=" + WidgetJob.running() + " reachable=" + reachable + " online=" + (any != null)
                + " batterySaver=" + saver + " dataSaver=" + data + " restricted=" + restricted + "]", e);
        return trouble;
    }

    /** Whether Data Saver keeps the app off `any`. */
    static boolean savesData(Context context, NetworkCapabilities any) {
        ConnectivityManager net = context.getSystemService(ConnectivityManager.class);
        return net != null
                && !any.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
                && net.getRestrictBackgroundStatus() == ConnectivityManager.RESTRICT_BACKGROUND_STATUS_ENABLED;
    }

    /** Whether the app may use a network now. */
    static boolean reachable(Context context) {
        ConnectivityManager net = context.getSystemService(ConnectivityManager.class);
        return net == null || net.getActiveNetwork() != null;
    }

    /**
     * From a worker thread: whether the app may use a network, giving Android a moment to open
     * it. A job can start just before the network it was promised reaches the app.
     */
    static boolean opens(Context context) {
        for (long left = WidgetJob.settleMs; left > 0; left -= 100) {
            if (reachable(context)) return true;
            try {
                Thread.sleep(100);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            }
        }
        return reachable(context);
    }

    /**
     * A network of the phone's that reaches the internet, or null. Unlike `getActiveNetwork()`,
     * this also sees one that Android is keeping from the app.
     */
    @SuppressWarnings("deprecation")
    static NetworkCapabilities connected(Context context) {
        ConnectivityManager net = context.getSystemService(ConnectivityManager.class);
        if (net == null) return null;
        NetworkCapabilities found = null;
        for (Network n : net.getAllNetworks()) {
            NetworkCapabilities c = net.getNetworkCapabilities(n);
            if (c == null
                    || !c.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    || !c.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) continue;
            // With both, the phone uses Wi-Fi.
            if (found == null || c.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)) found = c;
        }
        return found;
    }

    static boolean unreadable(Exception e) {
        return e instanceof JSONException || e.getCause() instanceof JSONException;
    }

    static void note(String what) {
        Log.i(TAG, what);
    }

    static void warn(String what, Exception e) {
        // A complaint about JSON can quote the whole answer, token and all.
        if (unreadable(e)) {
            Log.w(TAG, what + ": unreadable JSON");
            return;
        }
        String kind = e instanceof WidgetApi.Refused
                ? "HTTP " + ((WidgetApi.Refused) e).status
                : e.toString();
        // Log leaves out the trace of an UnknownHostException, so the class is named here.
        Log.w(TAG, what + ": " + kind, e);
    }
}
