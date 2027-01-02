package app.aprovan.zolvery;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

/** Where Firebase hands over messages and addresses. */
public class PushService extends FirebaseMessagingService {
    @Override
    public void onMessageReceived(RemoteMessage message) {
        Alerts.received(getApplicationContext(), message.getData());
    }

    @Override
    public void onDeletedMessages() {
        GameWidget.refresh(this);
    }

    @Override
    public void onRegistered(String id) {
        Courier.registered(id);
        Push.addressed(this, id);
    }
}
