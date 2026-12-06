package com.firecards.silgi;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 카드 HTML 을 그대로 띄우는 화면. 카드 파일은 앱 안에 복사해 두고 로컬 주소로 연다.
 * 카드를 열 때 bridge.js 를 맨 앞에 끼워 넣어, 연속 듣기를 ReaderService(화면이 꺼져도 도는 읽기)로 넘긴다.
 */
public class MainActivity extends Activity implements ReaderService.Listener {

    static final String HOST = "appassets.androidplatform.net";
    static final String BASE = "https://" + HOST;
    /** 이 앱에 들어 있는 카드 파일 하나(assets/card.html, 비밀번호 잠금 파일 그대로). */
    static final String MAIN = "/cards/main.html";
    /** 비밀번호로 푼 카드 화면. 앱이 살아 있는 동안만 메모리에 둔다(파일로 저장하지 않는다). */
    static volatile byte[] opened;

    private static final int REQ_IMPORT = 101, REQ_BACKUP_SAVE = 102, REQ_BACKUP_LOAD = 103;

    private FrameLayout root;
    private WebView web;
    private Bridge bridge;
    private CardStore store;
    private android.content.SharedPreferences prefs;
    private int baseZoom = 100; // 이 휴대폰에서 앱 화면이 원래 쓰던 글자 배율(참고용)
    private byte[] bridgeJs, unlockJs;
    private android.view.View full; // 전체 화면 영상
    private WebChromeClient.CustomViewCallback fullCb;

    private void exitFull() {
        if (full == null) return;
        root.removeView(full);
        full = null;
        WebChromeClient.CustomViewCallback cb = fullCb;
        fullCb = null;
        if (web != null) web.setVisibility(android.view.View.VISIBLE);
        if (Build.VERSION.SDK_INT >= 30 && getWindow().getInsetsController() != null) {
            getWindow().getInsetsController().show(WindowInsets.Type.systemBars());
        }
        if (cb != null) cb.onCustomViewHidden();
    }
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private String pendingBackup;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        store = new CardStore(this);
        prefs = getSharedPreferences("settings", MODE_PRIVATE);
        root = new FrameLayout(this);
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 35) {
            // 안드로이드 15 는 화면 끝까지 그리므로 상태 표시줄·내비게이션 바만큼 띄운다
            root.setOnApplyWindowInsetsListener((v, in) -> {
                Insets b = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets ime = in.getInsets(WindowInsets.Type.ime());
                v.setPadding(b.left, b.top, b.right, Math.max(b.bottom, ime.bottom));
                return WindowInsets.CONSUMED;
            });
        }
        try (InputStream in = getAssets().open("bridge.js")) {
            bridgeJs = readAll(in);
        } catch (IOException e) {
            bridgeJs = new byte[0];
        }
        try (InputStream a = getAssets().open("lect.js"); InputStream b = getAssets().open("unlock.js")) {
            byte[] l = readAll(a);
            byte[] both = new byte[bridgeJs.length + 1 + l.length];
            System.arraycopy(bridgeJs, 0, both, 0, bridgeJs.length);
            both[bridgeJs.length] = '\n';
            System.arraycopy(l, 0, both, bridgeJs.length + 1, l.length);
            bridgeJs = both;
            unlockJs = readAll(b);
        } catch (IOException e) {
            unlockJs = new byte[0];
        }
        ReaderService.listener = this;
        createWeb();
        String playing = ReaderService.activePage();
        web.loadUrl(BASE + (playing != null ? playing : MAIN));
        askNotificationPermission();
    }

    private void createWeb() {
        web = new WebView(this);
        bridge = new Bridge();
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        // 두 손가락 확대: 내장 확대 기능은 기본이 꺼져 있어 켠다. 화면 위 ＋/－ 버튼은 쓰지 않는다(문서 권고).
        s.setSupportZoom(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        // 글자 배율: 기본 100%(크롬 기본과 같게). 휴대폰 글꼴 크기를 따라 커지지 않도록 직접 정한다.
        baseZoom = s.getTextZoom();
        s.setTextZoom(prefs.getInt("textZoom", 100));
        web.addJavascriptInterface(bridge, "CardApp");
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        web.setWebChromeClient(new WebChromeClient() {
            // 강의 영상(유튜브 창)의 전체 화면 단추: 영상만 화면 가득 띄우고, 끝내면 원래 화면으로
            @Override
            public void onShowCustomView(android.view.View v, CustomViewCallback cb) {
                if (full != null) {
                    cb.onCustomViewHidden();
                    return;
                }
                full = v;
                fullCb = cb;
                v.setBackgroundColor(0xff000000);
                root.addView(v, new FrameLayout.LayoutParams(-1, -1));
                if (web != null) web.setVisibility(android.view.View.INVISIBLE);
                if (Build.VERSION.SDK_INT >= 30 && getWindow().getInsetsController() != null) {
                    getWindow().getInsetsController().hide(WindowInsets.Type.systemBars());
                    getWindow().getInsetsController().setSystemBarsBehavior(android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                }
            }

            @Override
            public void onHideCustomView() {
                exitFull();
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (!HOST.equals(u.getHost())) return null; // 글꼴 등 인터넷 자료는 그대로
                return serve(u.getPath());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost())) return false;
                if (!req.isForMainFrame()) return false; // 앱 안 강의 창(유튜브 영상)은 그 안에서 연다
                // 드라이브 쪽 링크 등은 바깥 앱(브라우저·드라이브)으로 연다
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (ActivityNotFoundException e) {
                    toast("열 수 있는 앱이 없습니다.");
                }
                return true;
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // 메모리 부족 등으로 화면 엔진이 끝나도 앱은 살리고 다시 띄운다(읽기는 서비스에서 계속된다)
                String url = view.getUrl();
                bridge.dead = true;
                root.removeView(view);
                view.destroy();
                createWeb();
                web.loadUrl(url != null ? url : BASE + MAIN);
                return true;
            }
        });
        root.removeAllViews();
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
    }

    private WebResourceResponse serve(String path) {
        if (path == null) return notFound();
        try {
            if (path.equals(MAIN)) {
                byte[] h = opened;
                // 푼 화면이 있으면 앱 연결 스크립트(읽기·강의 단추)를 넣어 내고, 없으면 잠금 화면을 낸다
                if (h == null) {
                    // 잠금(비밀번호) 없는 카드 파일이면 그대로 연다
                    byte[] raw;
                    try (InputStream in = getAssets().open("card.html")) {
                        raw = readAll(in);
                    }
                    if (!new String(raw, StandardCharsets.UTF_8).contains("id=\"lock-f\"")) opened = h = raw;
                }
                if (h != null) return resp("text/html", CardStore.inject(new ByteArrayInputStream(h), bridgeJs));
                return resp("text/html", CardStore.inject(getAssets().open("card.html"), unlockJs));
            }
        } catch (IOException e) {
            return notFound();
        }
        return notFound();
    }

    private static WebResourceResponse resp(String mime, InputStream in) {
        WebResourceResponse r = new WebResourceResponse(mime, "utf-8", in);
        Map<String, String> h = new HashMap<>();
        h.put("Cache-Control", "no-store");
        r.setResponseHeaders(h);
        return r;
    }

    private static WebResourceResponse notFound() {
        WebResourceResponse r = new WebResourceResponse("text/html", "utf-8",
                new ByteArrayInputStream("<meta charset=utf-8><p style='font:16px sans-serif;padding:20px'>파일을 찾을 수 없습니다. <a href='/cards/main.html'>처음으로</a>".getBytes(StandardCharsets.UTF_8)));
        r.setStatusCodeAndReasonPhrase(404, "Not Found");
        return r;
    }

    // ───────────── 서비스 → 화면 ─────────────

    @Override
    public void onReaderEvent(String json) {
        js("window.__cardApp&&__cardApp.ev(" + json + ")");
    }

    @Override
    public void onSingleEvent(String id, String type) {
        js("window.__cardApp&&__cardApp.u(" + JSONObject.quote(id) + "," + JSONObject.quote(type) + ")");
    }

    private void js(String code) {
        runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript(code, null);
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        ReaderService.listener = this;
        js("window.__cardApp&&__cardApp.sync();window.home&&home.refresh&&home.refresh()");
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        // 알림을 눌러 돌아왔는데 다른 화면이면 읽는 중인 카드 파일을 연다
        String p = ReaderService.activePage();
        if (p != null && web != null) {
            String cur = web.getUrl();
            if (cur == null || !Uri.parse(cur).getPath().equals(Uri.parse(BASE + p).getPath())) {
                web.loadUrl(BASE + p);
            }
        }
    }

    /**
     * 뒤로: 먼저 화면에 닫을 것(펼친 Claude 질문 칸, 검색 결과)이 있는지 묻고, 있으면 그것만 닫는다.
     * 없으면 이전 화면으로, 맨 처음 화면이면 앱을 나간다.
     */
    @Override
    public void onBackPressed() {
        if (full != null) {
            exitFull();
            return;
        }
        if (web == null) {
            super.onBackPressed();
            return;
        }
        web.evaluateJavascript("(function(){try{return !!(window.__back&&window.__back())}catch(e){return false}})()", r -> {
            if ("true".equals(r)) return;
            if (web != null && web.canGoBack()) web.goBack();
            else super.onBackPressed();
        });
    }

    @Override
    protected void onDestroy() {
        if (ReaderService.listener == this) ReaderService.listener = null;
        if (bridge != null) bridge.dead = true; // 화면이 없어지며 생기는 '멈춤' 호출은 무시한다
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
        io.shutdown();
        super.onDestroy();
    }

    // ───────────── 파일 가져오기·백업 ─────────────

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (res != RESULT_OK || data == null) {
            if (req == REQ_IMPORT) js("window.home&&home.imported(null)");
            return;
        }
        if (req == REQ_IMPORT) {
            final List<Uri> uris = new java.util.ArrayList<>();
            if (data.getClipData() != null) {
                for (int i = 0; i < data.getClipData().getItemCount(); i++) uris.add(data.getClipData().getItemAt(i).getUri());
            } else if (data.getData() != null) {
                uris.add(data.getData());
            }
            js("window.home&&home.busy(" + JSONObject.quote("가져오는 중… (" + uris.size() + "개)") + ")");
            io.execute(() -> {
                String result = store.importAll(uris);
                js("window.home&&home.imported(" + result + ")");
            });
        } else if (req == REQ_BACKUP_SAVE) {
            final Uri u = data.getData();
            final String text = pendingBackup;
            pendingBackup = null;
            io.execute(() -> {
                boolean ok = false;
                try (OutputStream out = getContentResolver().openOutputStream(u, "wt")) {
                    if (out != null && text != null) {
                        out.write(text.getBytes(StandardCharsets.UTF_8));
                        ok = true;
                    }
                } catch (IOException | RuntimeException ignored) {
                }
                js("window.home&&home.msg(" + JSONObject.quote(ok ? "기록을 저장했습니다." : "저장하지 못했습니다.") + ")");
            });
        } else if (req == REQ_BACKUP_LOAD) {
            final Uri u = data.getData();
            io.execute(() -> {
                String text = null;
                try (InputStream in = getContentResolver().openInputStream(u)) {
                    if (in != null) text = new String(readAll(in), StandardCharsets.UTF_8);
                } catch (IOException | RuntimeException ignored) {
                }
                js("window.home&&home.restore(" + JSONObject.quote(text == null ? "" : text) + ")");
            });
        }
    }

    static byte[] readAll(InputStream in) throws IOException {
        java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
        return b.toByteArray();
    }

    private void toast(String s) {
        runOnUiThread(() -> Toast.makeText(this, s, Toast.LENGTH_SHORT).show());
    }

    private void askNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
        }
    }

    private void startSvc(String action) {
        Intent i = new Intent(this, ReaderService.class).setAction(action);
        try {
            if (ReaderService.ACT_PLAY.equals(action)) startForegroundService(i);
            else startService(i);
        } catch (RuntimeException e) {
            toast("읽기를 시작하지 못했습니다: " + e.getClass().getSimpleName());
        }
    }

    /** 웹 화면에서 부르는 함수들. JS 스레드에서 불리므로 화면 일은 UI 스레드로 넘긴다. */
    final class Bridge {
        volatile boolean dead;

        // ── 카드 화면(bridge.js) ──
        @JavascriptInterface
        public void play(String json) {
            if (dead) return;
            ReaderService.pendingPlay = json;
            runOnUiThread(() -> startSvc(ReaderService.ACT_PLAY));
        }

        @JavascriptInterface
        public void speakOne(String id, String text, float rate) {
            if (dead) return;
            runOnUiThread(() -> {
                ReaderService s = ReaderService.get();
                if (s != null) {
                    s.whenReady(() -> s.speakSingle(id, text, rate));
                    return;
                }
                ReaderService.pendingSingleId = id;
                ReaderService.pendingSingleText = text;
                ReaderService.pendingRate = rate;
                startSvc(ReaderService.ACT_SINGLE);
            });
        }

        // 멈춤·속도·일시정지는 이미 떠 있는 서비스를 바로 부른다(화면이 꺼진 뒤 서비스 시작 제한에 걸리지 않게)
        @JavascriptInterface
        public void stop() {
            if (dead) return;
            runOnUiThread(() -> {
                ReaderService s = ReaderService.get();
                if (s != null) s.stopAll(false);
            });
        }

        @JavascriptInterface
        public void setRate(float rate) {
            if (dead) return;
            runOnUiThread(() -> {
                ReaderService s = ReaderService.get();
                if (s != null) s.setRate(rate);
            });
        }

        @JavascriptInterface
        public void toggle() {
            if (dead) return;
            runOnUiThread(() -> {
                ReaderService s = ReaderService.get();
                if (s != null) s.toggle();
            });
        }

        @JavascriptInterface
        public String state() {
            return ReaderService.stateJson();
        }

        // ── 잠금 화면(unlock.js) ──
        /** 비밀번호로 푼 카드 화면을 받아 두고 다시 연다. */
        @JavascriptInterface
        public void unlocked(String html) {
            if (dead || html == null || html.length() < 1000) return;
            opened = html.getBytes(StandardCharsets.UTF_8);
            runOnUiThread(() -> {
                if (web != null) web.loadUrl(BASE + MAIN);
            });
        }

        /** 이 휴대폰에서 한 번 맞춘 비밀번호 열쇠(카드 파일이 만든 값)를 기억해 다음부터 바로 연다. */
        @JavascriptInterface
        public String savedKey() {
            return prefs.getString("unlockKey", "");
        }

        @JavascriptInterface
        public void saveKey(String k) {
            if (k != null && k.matches("[0-9a-f]{64}")) prefs.edit().putString("unlockKey", k).apply();
        }

        // ── 처음 화면(home.html) ──
        @JavascriptInterface
        public String listCards() {
            return store.list();
        }

        @JavascriptInterface
        public void importCards() {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("*/*")
                        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(i, REQ_IMPORT);
                } catch (ActivityNotFoundException e) {
                    toast("파일 선택 창을 열 수 없습니다.");
                }
            });
        }

        @JavascriptInterface
        public boolean deleteCard(String name) {
            return store.delete(name);
        }

        @JavascriptInterface
        public void saveBackup(String json) {
            pendingBackup = json;
            runOnUiThread(() -> {
                String day = new SimpleDateFormat("yyyyMMdd", Locale.KOREA).format(new Date());
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/json")
                        .putExtra(Intent.EXTRA_TITLE, "카드기록_" + day + ".json");
                try {
                    startActivityForResult(i, REQ_BACKUP_SAVE);
                } catch (ActivityNotFoundException e) {
                    toast("저장 창을 열 수 없습니다.");
                }
            });
        }

        @JavascriptInterface
        public void loadBackup() {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("*/*");
                try {
                    startActivityForResult(i, REQ_BACKUP_LOAD);
                } catch (ActivityNotFoundException e) {
                    toast("파일 선택 창을 열 수 없습니다.");
                }
            });
        }

        @JavascriptInterface
        public void checkVoice() {
            runOnUiThread(() -> {
                final TextToSpeech[] t = new TextToSpeech[1];
                t[0] = new TextToSpeech(MainActivity.this, status -> {
                    String r;
                    if (status != TextToSpeech.SUCCESS) {
                        r = "none";
                    } else {
                        int a = t[0].isLanguageAvailable(Locale.KOREAN);
                        r = a >= TextToSpeech.LANG_AVAILABLE ? "ok" : "nokorean";
                    }
                    String eng = status == TextToSpeech.SUCCESS ? t[0].getDefaultEngine() : "";
                    t[0].shutdown();
                    js("window.home&&home.voice(" + JSONObject.quote(r) + "," + JSONObject.quote(eng == null ? "" : eng) + ")");
                });
            });
        }

        @JavascriptInterface
        public void openVoiceSettings() {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent("com.android.settings.TTS_SETTINGS"));
                } catch (ActivityNotFoundException e) {
                    startActivity(new Intent(Settings.ACTION_SETTINGS));
                }
            });
        }

        @JavascriptInterface
        public boolean batteryOk() {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            return pm.isIgnoringBatteryOptimizations(getPackageName());
        }

        @JavascriptInterface
        public void askBattery() {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                            Uri.parse("package:" + getPackageName())));
                } catch (ActivityNotFoundException e) {
                    startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
                }
            });
        }

        @JavascriptInterface
        public String textZoom() {
            try {
                return new JSONObject()
                        .put("zoom", prefs.getInt("textZoom", 100))
                        .put("base", baseZoom)
                        .put("font", Math.round(getResources().getConfiguration().fontScale * 100))
                        .toString();
            } catch (org.json.JSONException e) {
                return "{}";
            }
        }

        @JavascriptInterface
        public void setTextZoom(int z) {
            final int v = Math.max(70, Math.min(160, z));
            prefs.edit().putInt("textZoom", v).apply();
            runOnUiThread(() -> {
                if (web != null) web.getSettings().setTextZoom(v);
            });
        }

        // ── 첫 화면의 통합 검색·랜덤 듣기·Claude 질문 ──
        @JavascriptInterface
        public boolean hasIndex(String name, String sig) {
            return store.hasIndex(name, sig);
        }

        @JavascriptInterface
        public String loadIndex(String name, String sig) {
            return store.loadIndex(name, sig);
        }

        @JavascriptInterface
        public boolean saveIndex(String name, String sig, String json) {
            return store.saveIndex(name, sig, json);
        }

        @JavascriptInterface
        public String loadIndexPart(String name, String part, String sig) {
            return store.loadIndex(name, part, sig);
        }

        @JavascriptInterface
        public boolean saveIndexPart(String name, String part, String sig, String json) {
            return store.saveIndex(name, part, sig, json);
        }

        /** 첫 화면 「전체 순서대로」가 마지막으로 읽은 카드(읽기 서비스가 적어 둔다). */
        @JavascriptInterface
        public String mark(String key) {
            return ReaderService.mark(MainActivity.this, key);
        }

        @JavascriptInterface
        public boolean copyText(String text) {
            try {
                android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                cm.setPrimaryClip(android.content.ClipData.newPlainText("질문", text));
                return true;
            } catch (RuntimeException e) {
                return false;
            }
        }

        /** 인터넷 주소(https)만 바깥 앱으로 연다(Claude 앱 또는 브라우저). */
        @JavascriptInterface
        public void openUrl(String url) {
            if (url == null || !url.startsWith("https://")) return;
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (ActivityNotFoundException e) {
                    toast("열 수 있는 앱이 없습니다.");
                }
            });
        }

        @JavascriptInterface
        public String version() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (PackageManager.NameNotFoundException e) {
                return "";
            }
        }
    }
}
