package app.aprovan.zolvery;

import android.app.Activity;
import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Build;
import android.view.ContextThemeWrapper;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

/** What shows until the age check lets the player through. */
final class AgeScreen {
    private final Activity activity;
    private final Context context;
    private final Runnable retry;

    AgeScreen(Activity activity, Runnable retry) {
        this.activity = activity;
        // The launcher's own theme is see-through.
        this.context = new ContextThemeWrapper(activity, android.R.style.Theme_Material_Light_NoActionBar);
        this.retry = retry;
    }

    /** The same picture the browser's splash screen shows next. */
    void waiting() {
        present(logo());
    }

    private ImageView logo() {
        ImageView logo = new ImageView(context);
        logo.setImageResource(R.drawable.splash);
        logo.setScaleType(ImageView.ScaleType.CENTER);
        logo.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        logo.setBackgroundColor(context.getColor(R.color.backgroundColor));
        return logo;
    }

    private LinearLayout box() {
        LinearLayout box = new LinearLayout(context);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        int pad = dp(28);
        box.setPadding(pad, pad, pad, pad);

        ImageView logo = new ImageView(context);
        logo.setImageResource(R.drawable.splash);
        logo.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        LinearLayout.LayoutParams mark = new LinearLayout.LayoutParams(dp(56), dp(56));
        mark.bottomMargin = dp(20);
        box.addView(logo, mark);
        return box;
    }

    /** A page of the site's, filling the screen. Returns the waiting picture covering it. */
    View page(View page) {
        FrameLayout all = new FrameLayout(context);
        all.setBackgroundColor(context.getColor(R.color.backgroundColor));
        // A WebView sized to its content misjudges the height of the viewport.
        all.addView(page, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        ImageView cover = logo();
        all.addView(cover);
        inset(all);
        present(all);
        ViewCompat.requestApplyInsets(all);
        return cover;
    }

    /** Says something went wrong and offers another try. */
    void failed(int title, int text) {
        LinearLayout box = box();
        words(box, title, text);
        button(box, R.string.age_retry, true, retry);
        frame(box);
    }

    /** Says something and offers to close. */
    void told(int title, int text) {
        LinearLayout box = box();
        words(box, title, text);
        button(box, R.string.age_close, true, activity::finishAndRemoveTask);
        frame(box);
    }

    void show(AgeCheck.Outcome outcome) {
        LinearLayout box = box();

        switch (outcome) {
            case TOO_YOUNG:
                words(box, R.string.age_young_title, R.string.age_young_text);
                button(box, R.string.age_close, true, activity::finishAndRemoveTask);
                break;
            case VERIFY:
                words(box, R.string.age_verify_title, R.string.age_verify_text);
                store(box, () -> PlayStore.open(activity));
                break;
            case PENDING:
                words(box, R.string.age_pending_title, R.string.age_pending_text);
                button(box, R.string.age_retry, true, retry);
                break;
            case DECLINED:
                words(box, R.string.age_declined_title, R.string.age_declined_text);
                button(box, R.string.age_retry, true, retry);
                break;
            case STORE:
                words(box, R.string.age_failed_title, R.string.age_store_text);
                store(box, () -> PlayStore.open(activity));
                break;
            case SERVICES:
                words(box, R.string.age_failed_title, R.string.age_services_text);
                store(box, () -> PlayStore.show(activity, PlayStore.SERVICES));
                break;
            case UPDATE:
                words(box, R.string.age_update_title, R.string.age_update_text);
                store(box, () -> PlayStore.show(activity, activity.getPackageName()));
                break;
            default:
                words(box, R.string.age_failed_title, R.string.age_failed_text);
                button(box, R.string.age_retry, true, retry);
        }
        frame(box);
    }

    private void frame(LinearLayout box) {
        ScrollView scroll = new ScrollView(context);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(context.getColor(R.color.backgroundColor));
        scroll.addView(box, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT));
        inset(scroll);
        present(scroll);
        ViewCompat.requestApplyInsets(scroll);
    }

    private static void inset(View view) {
        ViewCompat.setOnApplyWindowInsetsListener(view, (v, insets) -> {
            Insets i = insets.getInsets(WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout()
                    | WindowInsetsCompat.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
    }

    private void present(View view) {
        activity.setContentView(view);
        WindowInsetsControllerCompat bars =
                WindowCompat.getInsetsController(activity.getWindow(), view);
        bars.setAppearanceLightStatusBars(true);
        bars.setAppearanceLightNavigationBars(true);
    }

    private void words(LinearLayout box, int title, int text) {
        TextView head = text(title, 20, R.color.ink);
        head.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        if (Build.VERSION.SDK_INT >= 28) head.setAccessibilityHeading(true);
        box.addView(head, row(0));
        TextView body = text(text, 16, R.color.muted);
        body.setLineSpacing(0, 1.15f);
        box.addView(body, row(8));
    }

    private TextView text(int id, int size, int color) {
        TextView t = new TextView(context);
        t.setText(context.getString(id, AgeCheck.LEAST));
        t.setTextSize(size);
        t.setTextColor(context.getColor(color));
        t.setGravity(Gravity.CENTER);
        t.setMaxWidth(dp(360));
        return t;
    }

    private interface Opener {
        boolean open();
    }

    private void store(LinearLayout box, Opener opener) {
        button(box, R.string.age_open_store, true, () -> {
            if (!opener.open()) Toast.makeText(context, R.string.age_no_store, Toast.LENGTH_SHORT).show();
        });
        button(box, R.string.age_retry, false, retry);
    }

    private void button(LinearLayout box, int label, boolean main, Runnable run) {
        Button b = new Button(context);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(16);
        b.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        b.setTextColor(main ? 0xFFFFFFFF : context.getColor(R.color.ink));
        GradientDrawable shape = new GradientDrawable();
        shape.setCornerRadius(dp(10));
        shape.setColor(context.getColor(main ? R.color.ink : R.color.soft));
        b.setBackground(new RippleDrawable(
                ColorStateList.valueOf(main ? 0x33FFFFFF : 0x1F000000), shape, null));
        b.setStateListAnimator(null);
        b.setMinHeight(dp(48));
        b.setMinimumHeight(dp(48));
        b.setMinWidth(dp(200));
        b.setMinimumWidth(dp(200));
        b.setPadding(dp(20), dp(8), dp(20), dp(8));
        b.setOnClickListener(v -> run.run());
        box.addView(b, row(main ? 24 : 10));
    }

    private LinearLayout.LayoutParams row(int top) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        p.topMargin = dp(top);
        return p;
    }

    private int dp(int n) {
        return Math.round(n * context.getResources().getDisplayMetrics().density);
    }
}
