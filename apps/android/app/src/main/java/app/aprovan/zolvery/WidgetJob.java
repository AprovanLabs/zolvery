package app.aprovan.zolvery;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * Keeps the app running, with the network, while widgets work. Battery Saver cuts off an app
 * that only a broadcast woke, and lets through an expedited job that asks for a network.
 * Work starts at once and the job joins it, so a slow or missing job delays nothing that
 * works without one. A second, patient job brings widgets back once the app may use the
 * network again. A third looks for news in widgets that can change by themselves.
 *
 * Everything here happens on the main thread unless it says otherwise.
 */
public class WidgetJob extends JobService {
    static final int NOW = 0x2a01, LATER = 0x2a02, REFRESH = 0x2a03;
    /** The least time between two timed refreshes. */
    static final long SOONEST_MS = 900_000;
    /** How long a failed request waits for the job. */
    static final long WAIT_MS = 3_000;
    /** After a job failed to come, requests stop waiting for one this long. */
    static final long DOUBT_MS = 60_000;
    /** How long a job gives the network to open. Shortened in tests. */
    static long settleMs = 2_000;
    private static final String WAITING = "waiting";

    interface Work {
        /** Calls `done` once finished. */
        void run(Runnable done);
    }

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final Object LOCK = new Object();
    private static final List<Runnable> holds = new ArrayList<>();
    private static Context app;
    private static WidgetJob service;
    private static JobParameters job;
    private static CountDownLatch coming;
    private static volatile CountDownLatch awaited;
    private static volatile boolean running, resuming, refreshing;
    private static volatile long doubtUntil;
    private static int under;
    private static long asked;

    /** From any thread. */
    static boolean running() {
        return running || resuming || refreshing;
    }

    static void reset() {
        holds.clear();
        end();
        settle();
        resuming = false;
        refreshing = false;
        doubtUntil = 0;
        under = 0;
        settleMs = 2_000;
    }

    /** Runs `work`, and calls `release` to let go of its broadcast once a job holds the app. */
    static void run(Context context, Runnable release, Work work) {
        app = context.getApplicationContext();
        if (running) release.run();
        else {
            holds.add(release);
            if (coming == null) schedule();
        }
        under++;
        work.run(() -> {
            holds.remove(release);
            if (--under > 0) return;
            if (coming != null) {
                settle();
                JobScheduler jobs = app.getSystemService(JobScheduler.class);
                if (jobs != null) jobs.cancel(NOW);
            }
            finish();
        });
    }

    private static JobInfo.Builder info(Context context, int id) {
        return new JobInfo.Builder(id, new ComponentName(context, WidgetJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY);
    }

    private static void schedule() {
        if (Build.VERSION.SDK_INT < 31) return;
        NetworkCapabilities net = WidgetFailure.connected(app);
        // Without a network, or under Data Saver, the job wouldn't start.
        if (net == null || WidgetFailure.savesData(app, net)) return;
        JobScheduler jobs = app.getSystemService(JobScheduler.class);
        if (jobs == null) return;
        try {
            asked = SystemClock.elapsedRealtime();
            if (jobs.schedule(info(app, NOW).setExpedited(true).build()) != JobScheduler.RESULT_SUCCESS) {
                WidgetFailure.note("No expedited job to spare");
                return;
            }
        } catch (RuntimeException e) {
            WidgetFailure.warn("Couldn't schedule a job", e);
            return;
        }
        coming = awaited = new CountDownLatch(1);
    }

    private static void settle() {
        if (coming != null) coming.countDown();
        coming = awaited = null;
    }

    /**
     * From a worker thread, after a request failed: waits a little for a job on its way, and
     * says whether one that wasn't running at `before` now holds the app.
     */
    static boolean joined(boolean before) {
        if (before) return false;
        CountDownLatch l = awaited;
        if (l != null && SystemClock.elapsedRealtime() >= doubtUntil) {
            try {
                if (!l.await(WAIT_MS, TimeUnit.MILLISECONDS)) {
                    doubtUntil = SystemClock.elapsedRealtime() + DOUBT_MS;
                    WidgetFailure.note("Job didn't start in " + WAIT_MS + " ms");
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        return running;
    }

    private static void finish() {
        if (!running) return;
        WidgetJob s = service;
        JobParameters p = job;
        end();
        s.jobFinished(p, false);
    }

    private static void end() {
        running = false;
        service = null;
        job = null;
    }

    private static SharedPreferences kept(Context context) {
        return context.getSharedPreferences("widget-waiting", Context.MODE_PRIVATE);
    }

    static Set<String> awaited(Context context) {
        synchronized (LOCK) {
            return new HashSet<>(kept(context).getStringSet(WAITING, new HashSet<>()));
        }
    }

    /** From any thread: whether widget `id` waits for the network. */
    static void await(Context context, int id, boolean waits) {
        synchronized (LOCK) {
            Set<String> ids = awaited(context);
            boolean changed = waits ? ids.add(String.valueOf(id)) : ids.remove(String.valueOf(id));
            if (changed) kept(context).edit().putStringSet(WAITING, ids).apply();
        }
        // The job under way reschedules itself.
        if (!waits || resuming) return;
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs == null) return;
        try {
            if (jobs.getPendingJob(LATER) == null) jobs.schedule(info(context, LATER)
                    .setBackoffCriteria(10_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL).build());
        } catch (RuntimeException e) {
            WidgetFailure.warn("Couldn't schedule a job for later", e);
        }
    }

    /** From any thread: asks for the next refresh when the soonest widget is due. */
    static void plan(Context context) {
        // The job under way plans the next when it ends.
        if (refreshing) return;
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs == null) return;
        try {
            long due = GameWidget.due(context);
            if (due < 0) {
                if (jobs.getPendingJob(REFRESH) != null) jobs.cancel(REFRESH);
                return;
            }
            jobs.schedule(info(context, REFRESH).setMinimumLatency(Math.max(SOONEST_MS, due)).build());
        } catch (RuntimeException e) {
            WidgetFailure.warn("Couldn't schedule a refresh", e);
        }
    }

    private boolean refresh(JobParameters params) {
        final Context c = getApplicationContext();
        refreshing = true;
        WidgetFailure.note("Refreshing widgets");
        MAIN.post(() -> GameWidget.refresh(c, () -> {
            refreshing = false;
            jobFinished(params, false);
            plan(c);
        }));
        return true;
    }

    private boolean resume(JobParameters params) {
        final Context c = getApplicationContext();
        Set<String> all = awaited(c);
        if (all.isEmpty()) return false;
        final int[] ids = new int[all.size()];
        int i = 0;
        for (String id : all) ids[i++] = Integer.parseInt(id);
        resuming = true;
        WidgetFailure.note("Network is back for " + ids.length + " widgets");
        // Posted, so that the job is running before it can finish.
        MAIN.post(() -> GameWidget.resume(c, ids, () -> {
            resuming = false;
            jobFinished(params, !awaited(c).isEmpty());
        }));
        return true;
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        return start(params.getJobId(), params);
    }

    boolean start(int id, JobParameters params) {
        if (id == LATER) return resume(params);
        if (id == REFRESH) return refresh(params);
        // The work it was for has ended, or its process has died.
        if (coming == null) return false;
        service = this;
        job = params;
        running = true;
        doubtUntil = 0;
        settle();
        WidgetFailure.note("Job started in " + (SystemClock.elapsedRealtime() - asked) + " ms");
        for (Runnable r : holds) r.run();
        holds.clear();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        if (Build.VERSION.SDK_INT >= 31)
            WidgetFailure.note("Job stopped, reason " + params.getStopReason());
        if (params.getJobId() == LATER) {
            resuming = false;
            return !awaited(this).isEmpty();
        }
        if (params.getJobId() == REFRESH) {
            refreshing = false;
            return true;
        }
        // The work under way ends by itself. A tap must never run again later.
        end();
        return false;
    }
}
