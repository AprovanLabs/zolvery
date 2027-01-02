package app.aprovan.zolvery;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.service.notification.StatusBarNotification;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.GeneralSecurityException;
import java.util.Map;
import org.json.JSONException;
import org.json.JSONObject;

/** Shows the notifications Firebase brings (FcmData and FcmMessage in zolvery/platform). */
final class Alerts {
    static final String CHANNEL = "alerts";
    /** Tells these apart from the ones the browser hands over. */
    static final int ID = 0x2a10;
    private static final int MOST = 2 * 1024 * 1024;
    private static final int WAIT_MS = 4_000;

    private Alerts() {}

    private static NotificationManager manager(Context c) {
        return c.getSystemService(NotificationManager.class);
    }

    /** Whether Android lets this app show notifications. */
    static boolean allowed(Context c) {
        if (!NotificationManagerCompat.from(c).areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT < 26) return true;
        NotificationChannel ch = manager(c).getNotificationChannel(CHANNEL);
        return ch == null || ch.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    /** Removes the notifications shown here. */
    static void clear(Context c) {
        NotificationManager m = manager(c);
        if (m == null) return;
        for (StatusBarNotification n : m.getActiveNotifications())
            if (n.getId() == ID) m.cancel(n.getTag(), ID);
    }

    /** Takes in a message. Blocks while fetching its picture. */
    static void received(Context c, Map<String, String> data) {
        String sealed = data.get("sealed");
        if (sealed != null) {
            JSONObject keys = Push.read(c).optJSONObject("keys");
            if (keys == null) return;
            try {
                show(c, new JSONObject(Seal.open(keys, sealed)));
            } catch (GeneralSecurityException | JSONException | RuntimeException e) {
                WidgetFailure.note("Dropped a notification that couldn't be read");
                return;
            }
        } else if (!"1".equals(data.get("wake"))) {
            return;
        }
        GameWidget.refresh(c);
    }

    /** A path on this site, or the home page. */
    static String path(String p) {
        return p != null && p.startsWith("/") && !p.startsWith("//") && p.indexOf('\\') < 0 ? p : "/";
    }

    private static void show(Context c, JSONObject m) throws JSONException {
        if (!allowed(c)) return;
        NotificationManager all = manager(c);
        if (Build.VERSION.SDK_INT >= 26)
            all.createNotificationChannel(new NotificationChannel(
                    CHANNEL, c.getString(R.string.alerts_channel), NotificationManager.IMPORTANCE_HIGH));
        String tag = m.optString("tag", "zolvery");
        String body = m.optString("body");
        Intent open = LauncherActivity.alerting(c, path(m.optString("path")));
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_notification_icon)
                .setColor(c.getColor(R.color.brand))
                .setContentTitle(m.getString("title"))
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setDefaults(Notification.DEFAULT_ALL)
                .setCategory(NotificationCompat.CATEGORY_SOCIAL)
                .setNumber(Math.max(0, m.optInt("badge")))
                .setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(c, tag.hashCode(), open,
                        PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        Bitmap picture = picture(c, m.optString("image"));
        if (picture != null)
            b.setLargeIcon(picture).setStyle(new NotificationCompat.BigPictureStyle()
                    .bigPicture(picture).bigLargeIcon((Bitmap) null).setSummaryText(body));
        all.notify(tag, ID, b.build());
    }

    /** The path of a table's preview picture, or null for any other address. */
    static String preview(String address) {
        if (address == null || address.isEmpty()) return null;
        Uri u = Uri.parse(address);
        String p = u.isHierarchical() ? u.getEncodedPath() : null;
        return p != null && p.matches("/preview/table/[A-Za-z0-9_./-]+") && !p.contains("..") ? p : null;
    }

    private static Bitmap picture(Context c, String address) {
        String p = preview(address);
        if (p == null) return null;
        HttpURLConnection from = null;
        try {
            from = (HttpURLConnection) new URL(c.getString(R.string.widgetOrigin) + p).openConnection();
            from.setConnectTimeout(WAIT_MS);
            from.setReadTimeout(WAIT_MS);
            from.setInstanceFollowRedirects(false);
            if (from.getResponseCode() != 200) return null;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = from.getInputStream()) {
                byte[] buf = new byte[16 * 1024];
                for (int n; (n = in.read(buf)) > 0; ) {
                    out.write(buf, 0, n);
                    if (out.size() > MOST) return null;
                }
            }
            byte[] raw = out.toByteArray();
            return BitmapFactory.decodeByteArray(raw, 0, raw.length);
        } catch (IOException | RuntimeException e) {
            WidgetFailure.warn("Couldn't fetch a notification's picture", e);
            return null;
        } finally {
            if (from != null) from.disconnect();
        }
    }
}
