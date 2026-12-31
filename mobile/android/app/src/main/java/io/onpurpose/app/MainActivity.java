package io.onpurpose.app;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** OnPurpose on a phone: the app from your server, with files, downloads and sign-ins wired to Android. */
public class MainActivity extends Activity {
    private static final int PICK = 1;
    private FrameLayout root;
    private WebView web;
    private String server;
    private ValueCallback<Uri[]> picking;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.ground));
        // Newer Android draws apps under the system bars and keyboard. Keep clear of both.
        root.setOnApplyWindowInsetsListener((v, in) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            }
            v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
            return in.consumeSystemWindowInsets();
        });
        setContentView(root);
        String saved = prefs().getString("server", null);
        server = Server.clean(saved != null ? saved : BuildConfig.SERVER);
        if (server == null) askServer(null);
        else if (!handBack(getIntent())) open("/app");
    }

    private SharedPreferences prefs() { return getSharedPreferences("app", MODE_PRIVATE); }

    private void open(String path) {
        root.removeAllViews();
        if (web != null) web.destroy();
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.ground));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setUserAgentString(s.getUserAgentString() + " OnPurposeApp/" + BuildConfig.VERSION_NAME);
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new Files());
        web.setDownloadListener((url, agent, disposition, type, size) -> download(url, disposition, type));
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        web.loadUrl(server + path);
    }

    private class Pages extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            String url = r.getUrl().toString();
            if (Server.owns(server, url)) return false;
            if (!r.isForMainFrame()) return true;
            if (url.equals("onpurpose://server")) { askServer(null); return true; }
            // Platforms refuse sign-ins inside an app window, so they open in the phone's browser.
            String scheme = String.valueOf(r.getUrl().getScheme());
            if (scheme.equals("https") || scheme.equals("http") || scheme.equals("mailto")) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (ActivityNotFoundException e) { say("No app on this phone can open that link."); }
            }
            return true;
        }
        @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) { if (r.isForMainFrame()) offline(); }
        @Override public void onPageFinished(WebView v, String url) { CookieManager.getInstance().flush(); }
        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { root.removeAllViews(); v.destroy(); web = null; open("/app"); return true; }
    }

    private class Files extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams p) {
            if (picking != null) picking.onReceiveValue(null);
            picking = done;
            Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            java.util.List<String> types = new java.util.ArrayList<>();
            for (String t : p.getAcceptTypes()) for (String x : t.split(",")) if (x.contains("/")) types.add(x.trim());
            if (!types.isEmpty()) i.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
            try { startActivityForResult(i, PICK); } catch (ActivityNotFoundException e) { picking = null; say("No file picker was found."); return false; }
            return true;
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (code != PICK || picking == null) return;
        Uri[] out = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) { out = new Uri[data.getClipData().getItemCount()]; for (int i = 0; i < out.length; i++) out[i] = data.getClipData().getItemAt(i).getUri(); }
            else if (data.getData() != null) out = new Uri[] {data.getData()};
        }
        picking.onReceiveValue(out);
        picking = null;
    }

    private void download(String url, String disposition, String type) {
        if (!Server.owns(server, url)) return;
        String name = URLUtil.guessFileName(url, disposition, type);
        DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url)).setTitle(name).setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        String cookie = CookieManager.getInstance().getCookie(url);
        if (cookie != null) r.addRequestHeader("Cookie", cookie);
        if (Build.VERSION.SDK_INT >= 29) r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
        else r.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, name);
        getSystemService(DownloadManager.class).enqueue(r);
        say("Downloading " + name);
    }

    /** A platform sign-in finished in the browser. The server checks it against this app's own session. */
    private boolean handBack(Intent i) {
        Uri u = i == null ? null : i.getData();
        if (u == null || server == null || !"onpurpose".equals(u.getScheme()) || !"oauth".equals(u.getHost())) return false;
        String p = u.getLastPathSegment();
        if (p == null || !p.matches("[a-z]+") || u.getEncodedQuery() == null) return false;
        String path = "/oauth/" + p + "?" + u.getEncodedQuery();
        if (web == null) open(path); else web.loadUrl(server + path);
        return true;
    }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); handBack(i); }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() { if (web != null && web.isAttachedToWindow() && web.canGoBack()) web.goBack(); else super.onBackPressed(); }
    @Override protected void onPause() { super.onPause(); CookieManager.getInstance().flush(); }
    @Override protected void onDestroy() { if (web != null) web.destroy(); super.onDestroy(); }

    // ---------- the two screens the app draws itself
    private void offline() {
        LinearLayout box = screen("Can’t reach OnPurpose", "Check your internet connection. The server at " + Uri.parse(server).getHost() + " may also be down.");
        box.addView(button("Try again", true, v -> open("/app")));
        box.addView(button("Use another server", false, v -> askServer(null)));
    }

    private void askServer(String problem) {
        LinearLayout box = screen("Where is your OnPurpose?", "Type the web address you use to open it.");
        EditText in = new EditText(this);
        in.setHint("example.com");
        in.setContentDescription("Web address");
        in.setSingleLine(true);
        in.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        in.setTextColor(getColor(R.color.ink));
        in.setHintTextColor(getColor(R.color.soft));
        if (server != null) in.setText(server);
        box.addView(in, wide(0));
        TextView err = text(problem == null ? "" : problem, 15, R.color.bad);
        box.addView(err, wide(8));
        Button go = button("Connect", true, null);
        go.setOnClickListener(v -> {
            String s = Server.clean(in.getText().toString());
            if (s == null) { err.setText("That address can’t be used. It should look like example.com and use https."); return; }
            go.setEnabled(false); go.setText("Connecting…"); err.setText("");
            new Thread(() -> {
                boolean ok = isOnPurpose(s);
                runOnUiThread(() -> {
                    if (isDestroyed()) return;
                    go.setEnabled(true); go.setText("Connect");
                    if (!ok) { err.setText("OnPurpose was not found there. Check the address and try again."); return; }
                    server = s;
                    prefs().edit().putString("server", s).apply();
                    open("/app");
                });
            }).start();
        });
        box.addView(go);
    }

    private static boolean isOnPurpose(String s) {
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(s + "/app.webmanifest").openConnection();
            c.setConnectTimeout(10000); c.setReadTimeout(10000); c.setInstanceFollowRedirects(false);
            try (InputStream in = c.getInputStream()) {
                byte[] b = new byte[4096]; int n = 0, k;
                while (n < b.length && (k = in.read(b, n, b.length - n)) > 0) n += k;
                return c.getResponseCode() == 200 && new String(b, 0, n, StandardCharsets.UTF_8).contains("\"OnPurpose\"");
            } finally { c.disconnect(); }
        } catch (Exception e) { return false; }
    }

    private LinearLayout screen(String title, String body) {
        root.removeAllViews();
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_VERTICAL);
        box.setPadding(dp(28), dp(28), dp(28), dp(28));
        TextView t = text(title, 28, R.color.ink);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        if (Build.VERSION.SDK_INT >= 28) t.setAccessibilityHeading(true);
        box.addView(t, wide(0));
        box.addView(text(body, 17, R.color.soft), wide(10));
        android.widget.ScrollView sv = new android.widget.ScrollView(this);
        sv.setFillViewport(true);
        sv.addView(box);
        root.addView(sv, new FrameLayout.LayoutParams(-1, -1));
        return box;
    }
    private TextView text(String s, int sp, int color) { TextView t = new TextView(this); t.setText(s); t.setTextSize(sp); t.setTextColor(getColor(color)); return t; }
    private Button button(String s, boolean main, View.OnClickListener on) {
        Button b = new Button(this);
        b.setText(s); b.setAllCaps(false); b.setTextSize(17); b.setMinHeight(dp(52)); b.setStateListAnimator(null);
        GradientDrawable g = new GradientDrawable();
        g.setCornerRadius(dp(8));
        g.setColor(main ? getColor(R.color.signal) : 0);
        if (!main) g.setStroke(dp(1), getColor(R.color.soft));
        b.setBackground(g);
        b.setTextColor(getColor(main ? R.color.signal_ink : R.color.ink));
        b.setOnClickListener(on);
        b.setLayoutParams(wide(16));
        return b;
    }
    private LinearLayout.LayoutParams wide(int top) { LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT); p.topMargin = dp(top); return p; }
    private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }
    private void say(String s) { Toast.makeText(this, s, Toast.LENGTH_LONG).show(); }
}
