package app.aprovan.zolvery;

import android.app.Notification;

public class DelegationService extends
        com.google.androidbrowserhelper.trusted.DelegationService {
    @Override
    public void onCreate() {
        super.onCreate();

    }

    /** A notification often means a turn has come, so widgets look too. */
    @Override
    public boolean onNotifyNotificationWithChannel(
            String tag, int id, Notification notification, String channel) {
        GameWidget.refresh(this);
        return super.onNotifyNotificationWithChannel(tag, id, notification, channel);
    }
}
