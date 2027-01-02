package app.aprovan.zolvery;

import android.content.Context;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailabilityLight;
import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.Tasks;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.installations.FirebaseInstallations;
import com.google.firebase.messaging.FirebaseMessaging;
import java.io.IOException;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.TimeUnit;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Firebase Cloud Messaging. Firebase starts only once a player has turned notifications on,
 * with the public values the server gives (FcmClient in zolvery/platform).
 */
class Courier {
    private static final long WAIT_S = 15;
    private static final Courier FIREBASE = new Courier();
    /** Replaces Firebase in tests. */
    static Courier given = FIREBASE;
    private static final BlockingQueue<String> registered = new ArrayBlockingQueue<>(1);

    static Courier get() {
        return given;
    }

    static void reset() {
        given = FIREBASE;
    }

    /** Whether this device can receive messages. Asks nothing of the network. */
    boolean available(Context c) {
        try {
            return GoogleApiAvailabilityLight.getInstance().isGooglePlayServicesAvailable(c)
                    == ConnectionResult.SUCCESS;
        } catch (RuntimeException e) {
            WidgetFailure.warn("Couldn't look for Google Play services", e);
            return false;
        }
    }

    /** Starts Firebase, which has to happen before a message can be received. */
    synchronized void start(Context c, JSONObject client) throws JSONException {
        if (!FirebaseApp.getApps(c).isEmpty()) return;
        String app = client.getString("app");
        FirebaseApp.initializeApp(c.getApplicationContext(), new FirebaseOptions.Builder()
                .setProjectId(client.getString("project"))
                .setApplicationId(app)
                .setGcmSenderId(app.split(":")[1])
                .setApiKey(client.getString("key"))
                .build());
    }

    /** The address messages for this device go to. Blocks. */
    String register(Context c, JSONObject client) throws Exception {
        start(c, client);
        registered.clear();
        await(FirebaseMessaging.getInstance().register());
        String id = registered.poll(WAIT_S, TimeUnit.SECONDS);
        if (id == null) throw new IOException("Firebase gave no address");
        return id;
    }

    /** Called by Firebase with the address. */
    static void registered(String id) {
        registered.clear();
        registered.offer(id);
    }

    /** Ends the registration and deletes the installation. Blocks. */
    void forget(Context c, JSONObject client) {
        try {
            start(c, client);
        } catch (JSONException | RuntimeException e) {
            WidgetFailure.warn("Couldn't start Firebase to leave it", e);
            return;
        }
        try {
            await(FirebaseMessaging.getInstance().unregister());
        } catch (Exception e) {
            WidgetFailure.warn("Couldn't unregister from Firebase", e);
        }
        try {
            await(FirebaseInstallations.getInstance().delete());
        } catch (Exception e) {
            WidgetFailure.warn("Couldn't delete the Firebase installation", e);
        }
    }

    private static <T> T await(Task<T> task) throws Exception {
        return Tasks.await(task, WAIT_S, TimeUnit.SECONDS);
    }
}
