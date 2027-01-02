package app.aprovan.zolvery;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import java.util.List;
import java.util.regex.Pattern;

/**
 * Which links to the site open in the app. The manifest claims every page on the host, because
 * Chrome hands notifications to the app only for addresses the manifest claims. Links to
 * other pages go on to the browser.
 */
final class AppLinks {
    /** The pages every phone app opens: APP_LINKS in zolvery/platform. */
    private static final Pattern LINKS = Pattern.compile("/(table/.+|t/.+|play/.+|tables)([?#].*)?");
    /** Marks an address a tapped notification opens: ALERT_SHELL in zolvery/platform. */
    private static final String ALERT = "alert";
    /** An address only browsers claim. */
    private static final Uri ANYWHERE = Uri.parse("https://example.com/");

    private AppLinks() {}

    static boolean claims(String path) {
        return LINKS.matcher(path).matches();
    }

    /** Whether `link` opens in the app: a claimed page, a notification's, or a pairing under way. */
    static boolean keeps(Context c, Uri link) {
        if (link == null || !"https".equals(link.getScheme())
                || !c.getString(R.string.hostName).equalsIgnoreCase(link.getHost())) return true;
        String path = link.getEncodedPath() == null ? "" : link.getEncodedPath();
        if (claims(path) || ALERT.equals(link.getQueryParameter("shell"))) return true;
        return WidgetKey.awaits(c, link);
    }

    /**
     * Whether the browser itself handed over the link `from` sent, as it does when a link
     * opened from another app redirects to the site. Links tapped on a page name that page.
     */
    static boolean handedOver(Uri from, Intent browser) {
        return from != null && "android-app".equals(from.getScheme())
                && browser.getPackage().equals(from.getHost());
    }

    /** Opens `link` in the player's browser. Null when the device has none. */
    static Intent inBrowser(Context c, Uri link) {
        PackageManager pm = c.getPackageManager();
        Intent any = new Intent(Intent.ACTION_VIEW, ANYWHERE).addCategory(Intent.CATEGORY_BROWSABLE);
        List<ResolveInfo> all = pm.queryIntentActivities(any, PackageManager.MATCH_DEFAULT_ONLY);
        ResolveInfo chosen = pm.resolveActivity(any, PackageManager.MATCH_DEFAULT_ONLY);
        String browser = null;
        for (ResolveInfo r : all) {
            String name = r.activityInfo.packageName;
            if (name.equals(c.getPackageName())) continue;
            // Without a default, Android answers with its chooser, which isn't in the list.
            if (chosen != null && chosen.activityInfo != null && name.equals(chosen.activityInfo.packageName)) {
                browser = name;
                break;
            }
            if (browser == null) browser = name;
        }
        if (browser == null) return null;
        return new Intent(Intent.ACTION_VIEW, link)
                .addCategory(Intent.CATEGORY_BROWSABLE)
                .setPackage(browser)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }
}
