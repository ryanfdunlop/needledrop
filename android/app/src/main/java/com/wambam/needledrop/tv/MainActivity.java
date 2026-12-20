package com.wambam.needledrop.tv;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Bitmap;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.util.Locale;

/**
 * NeedleDrop Fire TV shell (debug beta).
 * Full-screen WebView pointed at the laptop-hosted /tv page. No JS bridge, no file access,
 * standard TLS, same-origin navigation only. Back opens a native menu.
 */
public class MainActivity extends Activity {

    static final String DEFAULT_URL = "http://192.168.2.30:8787/tv";
    static final String PREFS = "needledrop";
    static final String KEY_URL = "game_url";

    private WebView web;
    private FrameLayout root;
    private LinearLayout errorPanel;
    private TextView errorText;
    private TextView banner;
    private String gameUrl;
    private int subresourceErrors = 0;
    private boolean mainFrameFailed = false;
    private final Handler ui = new Handler(Looper.getMainLooper());

    // Injected after each page load. Adds a visible focus ring, D-pad spatial navigation,
    // TV-friendly <select> cycling, and tracks media so it can be stopped when backgrounded.
    // Not a JS bridge: nothing native is exposed to the page.
    static final String HELPER_JS =
        "(function(){if(window.__nd)return;window.__nd=1;" +
        "var s=document.createElement('style');s.textContent=" +
        "':focus{outline:4px solid #FFD400 !important;outline-offset:3px !important;box-shadow:0 0 0 8px rgba(255,212,0,.35) !important}" +
        "html{scroll-behavior:smooth}';(document.head||document.documentElement).appendChild(s);" +
        "var M=window.__ndMedia=window.__ndMedia||{a:[],c:[]};" +
        "try{var OA=window.Audio;if(OA&&!OA.__nd){var NA=function(u){var a=new OA(u);M.a.push(a);return a};NA.prototype=OA.prototype;NA.__nd=1;window.Audio=NA}}catch(e){}" +
        "['AudioContext','webkitAudioContext'].forEach(function(k){try{var O=window[k];if(O&&!O.__nd){var N=function(o){var c=o?new O(o):new O();M.c.push(c);return c};N.prototype=O.prototype;N.__nd=1;window[k]=N}}catch(e){}});" +
        "var SEL='button,a[href],input:not([type=hidden]),select,textarea,[tabindex]:not([tabindex=\"-1\"])';" +
        "function vis(e){if(e.disabled)return false;var r=e.getBoundingClientRect();if(r.width<2||r.height<2)return false;var st=getComputedStyle(e);return st.visibility!=='hidden'&&st.display!=='none'}" +
        "function all(){return Array.prototype.filter.call(document.querySelectorAll(SEL),vis)}" +
        "function go(el){el.focus({preventScroll:true});el.scrollIntoView({block:'center',inline:'nearest',behavior:'smooth'})}" +
        "function isText(e){if(!e)return false;if(e.tagName==='TEXTAREA')return true;if(e.tagName!=='INPUT')return false;return !/^(button|submit|reset|checkbox|radio|range|color|file|image)$/i.test(e.type)}" +
        "window.__ndFirst=function(){var a=document.activeElement;if(a&&a!==document.body&&vis(a))return;var l=all();if(l.length)go(l[0])};" +
        "window.__ndSelect=function(){var e=document.activeElement;if(!e||e===document.body){window.__ndFirst();return 'none'}" +
        " if(isText(e))return 'text';" +
        " if(e.tagName==='SELECT'){if(e.options.length){e.selectedIndex=(e.selectedIndex+1)%e.options.length;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))}return 'select'}" +
        " e.click();return 'click'};" +
        "window.__ndStop=function(){try{document.querySelectorAll('audio,video').forEach(function(m){m.pause()});M.a.forEach(function(a){try{a.pause()}catch(x){}});M.c.forEach(function(c){try{c.suspend()}catch(x){}})}catch(e){}return 'stopped'};" +
        "window.__ndWake=function(){M.c.forEach(function(c){try{c.resume()}catch(x){}});return 'ok'};" +
        "document.addEventListener('keydown',function(ev){if(ev.defaultPrevented)return;var k=ev.key;" +
        " var d={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[k];if(!d)return;" +
        " var cur=document.activeElement;" +
        " if(cur&&cur.tagName==='SELECT'&&d[1]===0){var n=cur.options.length;if(n){cur.selectedIndex=(cur.selectedIndex+d[0]+n)%n;cur.dispatchEvent(new Event('input',{bubbles:true}));cur.dispatchEvent(new Event('change',{bubbles:true}))}ev.preventDefault();return}" +
        " if(isText(cur)&&d[1]===0)return;" +
        " var l=all();if(!cur||cur===document.body||l.indexOf(cur)<0){if(l.length){go(l[0]);ev.preventDefault()}return}" +
        " var r=cur.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2,best=null,bs=1e12;" +
        " l.forEach(function(e){if(e===cur)return;var q=e.getBoundingClientRect(),x=q.left+q.width/2-cx,y=q.top+q.height/2-cy;" +
        "  var along=x*d[0]+y*d[1];if(along<=4)return;var across=Math.abs(x*d[1]+y*d[0]);var sc=along+across*2.5;if(sc<bs){bs=sc;best=e}});" +
        " if(best)go(best);else window.scrollBy({top:d[1]*innerHeight*0.4,left:d[0]*innerWidth*0.4,behavior:'smooth'});" +
        " ev.preventDefault()},false);" +
        "window.__ndFirst();})();";

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        WebView.setWebContentsDebuggingEnabled(true); // debug build only (adb-only access)

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        buildErrorPanel();
        buildBanner();
        setContentView(root);
        configureWebView();

        SharedPreferences p = getSharedPreferences(PREFS, MODE_PRIVATE);
        gameUrl = p.getString(KEY_URL, null);
        if (gameUrl == null || validate(gameUrl) != null) {
            gameUrl = DEFAULT_URL;
            showAddressDialog(true);
        } else {
            load();
        }
    }

    // ---------- WebView setup ----------

    private void configureWebView() {
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setGeolocationEnabled(false);
        s.setSaveFormData(false);
        s.setSupportMultipleWindows(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        web.setBackgroundColor(Color.BLACK);
        web.setDownloadListener(null);

        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest r) { r.deny(); } // no mic/camera
        });

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (sameOrigin(r.getUrl())) return false;
                toast("Blocked link outside the game: " + r.getUrl().getHost());
                return true;
            }

            @Override
            public void onPageStarted(WebView v, String url, Bitmap fav) {
                mainFrameFailed = false;
                subresourceErrors = 0;
                banner.setVisibility(View.GONE);
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                if (mainFrameFailed) return;
                errorPanel.setVisibility(View.GONE);
                v.evaluateJavascript(HELPER_JS, null);
                v.requestFocus();
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) {
                    showMainError("Can't reach the game at\n" + gameUrl + "\n\n" + e.getDescription()
                        + "\n\nCheck the laptop server window is open and both are on the home Wi-Fi.");
                } else {
                    subresourceIssue(r.getUrl());
                }
            }

            @Override
            public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse resp) {
                if (r.isForMainFrame()) {
                    showMainError("The game server answered HTTP " + resp.getStatusCode() + " for\n" + gameUrl
                        + "\n\nCheck the address (it should end in /tv).");
                } else {
                    subresourceIssue(r.getUrl());
                }
            }

            @Override
            public void onReceivedSslError(WebView v, SslErrorHandler h, SslError err) {
                h.cancel(); // standard TLS validation: never proceed past certificate errors
                showMainError("Secure connection failed (certificate problem) for\n" + err.getUrl());
            }

            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                // Recreate the WebView instead of crashing the app.
                root.removeView(web);
                web.destroy();
                web = new WebView(MainActivity.this);
                root.addView(web, 0, new FrameLayout.LayoutParams(-1, -1));
                configureWebView();
                showMainError("The game page stopped unexpectedly.");
                return true;
            }
        });
    }

    private void load() {
        errorPanel.setVisibility(View.GONE);
        web.setVisibility(View.VISIBLE);
        web.loadUrl(gameUrl);
        web.requestFocus();
    }

    private boolean sameOrigin(Uri u) {
        Uri g = Uri.parse(gameUrl);
        if (u == null || u.getScheme() == null || u.getHost() == null) return false;
        return u.getScheme().equalsIgnoreCase(g.getScheme())
            && u.getHost().equalsIgnoreCase(g.getHost())
            && port(u) == port(g);
    }

    private static int port(Uri u) {
        if (u.getPort() != -1) return u.getPort();
        return "https".equalsIgnoreCase(u.getScheme()) ? 443 : 80;
    }

    /** Returns null if OK, otherwise a reason. http:// only for private LAN hosts; never file:// etc. */
    static String validate(String url) {
        if (url == null) return "Empty address";
        Uri u = Uri.parse(url.trim());
        String sc = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.US);
        String host = u.getHost();
        if (host == null || host.isEmpty()) return "Address needs a host, e.g. http://192.168.2.30:8787/tv";
        if (sc.equals("https")) return null;
        if (sc.equals("http")) {
            if (isPrivateHost(host)) return null;
            return "Plain http:// is only allowed for home-network addresses. Use https:// for anything else.";
        }
        return "Only http:// (home network) or https:// addresses are allowed.";
    }

    static boolean isPrivateHost(String h) {
        h = h.toLowerCase(Locale.US);
        if (h.endsWith(".local")) return true;
        if (h.startsWith("192.168.") || h.startsWith("10.")) return true;
        if (h.startsWith("172.")) {
            String[] p = h.split("\\.");
            try { int n = Integer.parseInt(p[1]); return n >= 16 && n <= 31; } catch (Exception e) { return false; }
        }
        return false;
    }

    // ---------- Error UI ----------

    private void buildErrorPanel() {
        errorPanel = new LinearLayout(this);
        errorPanel.setOrientation(LinearLayout.VERTICAL);
        errorPanel.setGravity(Gravity.CENTER);
        errorPanel.setBackgroundColor(Color.rgb(18, 14, 40));
        errorPanel.setPadding(dp(48), dp(32), dp(48), dp(32));
        errorText = new TextView(this);
        errorText.setTextColor(Color.WHITE);
        errorText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        errorText.setGravity(Gravity.CENTER);
        errorPanel.addView(errorText);
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER);
        row.setPadding(0, dp(24), 0, 0);
        Button retry = button("Retry", v -> load());
        row.addView(retry);
        row.addView(button("Change address", v -> showAddressDialog(false)));
        row.addView(button("Exit", v -> finish()));
        errorPanel.addView(row);
        errorPanel.setVisibility(View.GONE);
        root.addView(errorPanel, new FrameLayout.LayoutParams(-1, -1));
        errorPanel.setTag(retry);
    }

    private void buildBanner() {
        banner = new TextView(this);
        banner.setTextColor(Color.BLACK);
        banner.setBackgroundColor(Color.rgb(255, 212, 0));
        banner.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        banner.setPadding(dp(12), dp(6), dp(12), dp(6));
        banner.setVisibility(View.GONE);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.END);
        lp.setMargins(0, 0, dp(16), dp(16));
        root.addView(banner, lp);
    }

    private Button button(String label, View.OnClickListener l) {
        Button b = new Button(this);
        b.setText(label);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        b.setFocusable(true);
        b.setOnClickListener(l);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-2, -2);
        lp.setMargins(dp(12), 0, dp(12), 0);
        b.setLayoutParams(lp);
        b.setOnFocusChangeListener((v, f) -> v.setAlpha(f ? 1f : 0.7f));
        b.setAlpha(0.7f);
        return b;
    }

    private void showMainError(String msg) {
        mainFrameFailed = true;
        errorText.setText(msg);
        errorPanel.setVisibility(View.VISIBLE);
        ((View) errorPanel.getTag()).requestFocus();
    }

    private void subresourceIssue(Uri u) {
        subresourceErrors++;
        banner.setText(subresourceErrors + " item(s) failed to load. Game still running. Back > Reload if sound or pictures are missing.");
        banner.setVisibility(View.VISIBLE);
        ui.removeCallbacksAndMessages("banner");
        ui.postAtTime(() -> banner.setVisibility(View.GONE), "banner",
            android.os.SystemClock.uptimeMillis() + 8000);
    }

    // ---------- Keys ----------

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int k = e.getKeyCode();
        boolean webActive = errorPanel.getVisibility() != View.VISIBLE && web.hasFocus();
        if (webActive && (k == KeyEvent.KEYCODE_DPAD_CENTER || k == KeyEvent.KEYCODE_ENTER
                || k == KeyEvent.KEYCODE_NUMPAD_ENTER || k == KeyEvent.KEYCODE_BUTTON_A)) {
            if (e.getAction() == KeyEvent.ACTION_UP) {
                web.evaluateJavascript("window.__ndSelect?window.__ndSelect():'none'", r -> {
                    if (r != null && r.contains("text")) showKeyboard();
                });
            }
            return true;
        }
        if (k == KeyEvent.KEYCODE_BACK) {
            if (e.getAction() == KeyEvent.ACTION_UP) showBackMenu();
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    private void showKeyboard() {
        InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
        web.requestFocus();
        imm.showSoftInput(web, InputMethodManager.SHOW_IMPLICIT);
    }

    private void showBackMenu() {
        String[] items = {"Resume", "Reload game", "Change address", "Exit NeedleDrop"};
        new AlertDialog.Builder(this, AlertDialog.THEME_DEVICE_DEFAULT_DARK)
            .setTitle("NeedleDrop")
            .setItems(items, (d, i) -> {
                if (i == 1) confirmReload();
                else if (i == 2) showAddressDialog(false);
                else if (i == 3) finish();
            })
            .show();
    }

    private void confirmReload() {
        new AlertDialog.Builder(this, AlertDialog.THEME_DEVICE_DEFAULT_DARK)
            .setTitle("Reload the game page?")
            .setMessage("A round in progress on this TV may be lost.")
            .setPositiveButton("Reload", (d, w) -> load())
            .setNegativeButton("Cancel", null)
            .show();
    }

    private void showAddressDialog(boolean firstRun) {
        final EditText in = new EditText(this);
        in.setText(gameUrl);
        in.setSingleLine(true);
        in.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        in.setImeOptions(EditorInfo.IME_ACTION_DONE);
        in.setSelection(in.getText().length());
        AlertDialog.Builder bld = new AlertDialog.Builder(this, AlertDialog.THEME_DEVICE_DEFAULT_DARK)
            .setTitle(firstRun ? "Game address (laptop on home Wi-Fi)" : "Change game address")
            .setMessage("Default: " + DEFAULT_URL)
            .setView(in)
            .setPositiveButton(firstRun ? "Start" : "Save and load", null)
            .setNeutralButton("Use default", null);
        if (!firstRun) bld.setNegativeButton("Cancel", null);
        bld.setCancelable(!firstRun);
        AlertDialog d = bld.create();
        d.setOnShowListener(x -> {
            d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
                if (apply(in.getText().toString().trim())) d.dismiss();
            });
            d.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(v -> {
                if (apply(DEFAULT_URL)) d.dismiss();
            });
            d.getButton(AlertDialog.BUTTON_POSITIVE).requestFocus();
        });
        d.show();
    }

    private boolean apply(String url) {
        String why = validate(url);
        if (why != null) { toast(why); return false; }
        gameUrl = url;
        getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(KEY_URL, url).apply();
        load();
        return true;
    }

    // ---------- Lifecycle: stop sound when backgrounded, never auto-reload ----------

    @Override
    protected void onPause() {
        if (web != null) {
            web.evaluateJavascript("window.__ndStop&&window.__ndStop()", null);
            web.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onStop() {
        if (web != null) web.pauseTimers();
        super.onStop();
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (web != null) web.resumeTimers();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) {
            web.onResume();
            web.evaluateJavascript("window.__ndWake&&window.__ndWake()", null);
        }
    }

    @Override
    protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }

    private void toast(String s) { Toast.makeText(this, s, Toast.LENGTH_LONG).show(); }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
}
