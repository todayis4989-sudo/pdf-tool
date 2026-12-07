package com.firecards.book;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebChromeClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.view.WindowInsets;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.SequenceInputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 소방 웹교재: 사용자가 자기 로그인으로 내보낸 교재 묶음(.fpe)을 휴대폰 안에서 사이트와 같은 경로로 띄운다.
 * 서버 기능(/api)은 없음으로 답해 화면이 휴대폰 저장만 쓰게 하고, 브라우저 음성은 안드로이드 음성으로 바꾼다.
 */
public class MainActivity extends Activity implements SpeakService.Listener {
    static final String HOST = "appassets.androidplatform.net";
    static final String BASE = "https://" + HOST;
    private static final int REQ_IMPORT = 201, REQ_PHOTO = 202, REQ_EXPORT = 203;
    private static final Pattern HEAD = Pattern.compile("<head(\\s[^>]*)?>", Pattern.CASE_INSENSITIVE);

    private FrameLayout root;
    private WebView web;
    private BookStore book;
    private byte[] ttsJs;
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        book = new BookStore(this);
        root = new FrameLayout(this);
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 35) {
            root.setOnApplyWindowInsetsListener((v, in) -> {
                Insets b = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets ime = in.getInsets(WindowInsets.Type.ime());
                v.setPadding(b.left, b.top, b.right, Math.max(b.bottom, ime.bottom));
                return WindowInsets.CONSUMED;
            });
        }
        try (InputStream in = getAssets().open("tts.js")) {
            ttsJs = readAll(in);
        } catch (IOException e) {
            ttsJs = new byte[0];
        }
        SpeakService.listener = this;
        createWeb();
        if (saved == null || web.restoreState(saved) == null) {
            web.loadUrl(BASE + "/start.html");
        }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
        }
    }

    private void createWeb() {
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setTextZoom(getSharedPreferences("app", MODE_PRIVATE).getInt("zoom", 100));
        web.setBackgroundColor(0xff0b1220);
        web.addJavascriptInterface(new App(), "App");
        web.addJavascriptInterface(new Tts(), "BookTts");
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (!HOST.equals(u.getHost())) return null;
                return serve(u.getPath());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost())) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (ActivityNotFoundException e) {
                    toast("열 수 있는 앱이 없습니다.");
                }
                return true;
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                String url = view.getUrl();
                root.removeView(view);
                view.destroy();
                createWeb();
                web.loadUrl(url != null ? url : BASE + "/start.html");
                return true;
            }
        });
        root.removeAllViews();
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
    }

    // ───────────── 경로별로 내어 주기 ─────────────

    private WebResourceResponse serve(String path) {
        if (path == null) path = "/";
        try {
            if (path.equals("/start.html")) return resp("text/html", getAssets().open("start.html"));
            // 앱이 만든 화면(암기카드 도구): assets/bk/
            if (path.startsWith("/bk/") && path.matches("/bk/[a-z0-9-]+\\.(html|js)")) {
                String a = path.substring(1);
                if (path.endsWith(".html")) return resp("text/html", inject(getAssets().open(a), ttsJs));
                return resp("application/javascript", getAssets().open(a));
            }
            // 앱에 넣은 글꼴(상권 카드와 같은 IBM Plex Sans KR·JetBrains Mono): assets/fonts/
            if (path.matches("/fonts/[A-Za-z0-9-]+\\.ttf")) {
                WebResourceResponse r = resp("font/ttf", getAssets().open(path.substring(1)));
                r.setResponseHeaders(java.util.Collections.singletonMap("Cache-Control", "max-age=31536000"));
                return r;
            }
            if (path.equals("/me.img")) {
                File me = new File(getFilesDir(), "me.img");
                if (!me.isFile()) return notFound();
                return resp("image/jpeg", new FileInputStream(me));
            }
            if (path.startsWith("/api/")) {
                WebResourceResponse r = new WebResourceResponse("application/json", "utf-8", new ByteArrayInputStream("{}".getBytes(StandardCharsets.UTF_8)));
                r.setStatusCodeAndReasonPhrase(404, "Not Found");
                return r;
            }
            if (path.equals("/talk.js")) return resp("application/javascript", new ByteArrayInputStream(new byte[0]));
            if (path.equals("/") || path.isEmpty()) path = "/study";
            if (path.length() > 1 && path.endsWith("/")) path = path.substring(0, path.length() - 1);
            Object[] f = book.find(path);
            if (f == null) return notFound();
            String mime = (String) f[0];
            File file = (File) f[1];
            if (mime.equals("text/html")) return resp("text/html", inject(new FileInputStream(file), ttsJs));
            return resp(mime, new FileInputStream(file));
        } catch (IOException e) {
            return notFound();
        }
    }

    private static WebResourceResponse resp(String mime, InputStream in) {
        boolean text = mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json") || mime.contains("svg");
        WebResourceResponse r = new WebResourceResponse(mime, text ? "utf-8" : null, in);
        Map<String, String> h = new HashMap<>();
        h.put("Cache-Control", "no-store");
        r.setResponseHeaders(h);
        return r;
    }

    private WebResourceResponse notFound() {
        String m = book.has() ? "이 앱에 없는 화면입니다(댓글·의견 등 서버 기능은 쓸 수 없습니다)." : "아직 가져온 교재가 없습니다.";
        WebResourceResponse r = new WebResourceResponse("text/html", "utf-8", new ByteArrayInputStream(
                ("<meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><body style='background:#0b1220;color:#e6edf7;font:16px sans-serif;padding:20px'><p>" + m
                        + "<p><a style='color:#8ab4f8' href='/start.html'>앱 메뉴</a> · <a style='color:#8ab4f8' href='/study'>교재</a>").getBytes(StandardCharsets.UTF_8)));
        r.setStatusCodeAndReasonPhrase(404, "Not Found");
        return r;
    }

    /** HTML 의 <head> 바로 뒤(없으면 맨 앞)에 스크립트를 끼워 넣는다. */
    static InputStream inject(InputStream raw, byte[] script) throws IOException {
        java.io.BufferedInputStream in = new java.io.BufferedInputStream(raw, 65536);
        byte[] head = new byte[65536];
        int n = 0, r;
        while (n < head.length && (r = in.read(head, n, head.length - n)) > 0) n += r;
        Matcher m = HEAD.matcher(new String(head, 0, n, StandardCharsets.ISO_8859_1));
        int at = m.find() ? m.end() : 0;
        List<InputStream> parts = Arrays.asList(
                new ByteArrayInputStream(head, 0, at),
                new ByteArrayInputStream("<script>".getBytes(StandardCharsets.UTF_8)),
                new ByteArrayInputStream(script),
                new ByteArrayInputStream("</script>".getBytes(StandardCharsets.UTF_8)),
                new ByteArrayInputStream(head, at, n - at),
                in);
        return new SequenceInputStream(Collections.enumeration(parts));
    }

    // ───────────── 음성 ─────────────

    @Override
    public void onSpeech(String id, String type) {
        js("window.__tts&&__tts.ev(" + JSONObject.quote(id) + "," + JSONObject.quote(type) + ")");
    }

    @Override
    public void onStopped() {
        js("window.__tts&&__tts.stopped()");
    }

    private void js(String code) {
        runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript(code, null);
        });
    }

    final class Tts {
        @JavascriptInterface
        public void speak(String id, String text, float rate, float pitch) {
            runOnUiThread(() -> {
                SpeakService s = SpeakService.get();
                if (s != null) {
                    s.speak(id, text, rate, pitch);
                    return;
                }
                SpeakService.waiting.add(() -> {
                    SpeakService t = SpeakService.get();
                    if (t != null) t.speak(id, text, rate, pitch);
                });
                if (SpeakService.waiting.size() == 1) {
                    try {
                        startForegroundService(new Intent(MainActivity.this, SpeakService.class).setAction(SpeakService.ACT_START));
                    } catch (RuntimeException e) {
                        SpeakService.waiting.clear();
                        toast("읽기를 시작하지 못했습니다. 앱 화면을 켠 상태에서 다시 눌러 주세요.");
                        onStopped();
                    }
                }
            });
        }

        @JavascriptInterface
        public void stop() {
            runOnUiThread(() -> {
                SpeakService.waiting.clear();
                SpeakService s = SpeakService.get();
                if (s != null) s.stop();
            });
        }
    }

    // ───────────── 앱 메뉴(start.html) ─────────────

    final class App {
        @JavascriptInterface
        public String info() {
            return book.has() ? "{\"has\":true,\"time\":" + book.time() + "}" : "{\"has\":false}";
        }

        @JavascriptInterface
        public String version() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (PackageManager.NameNotFoundException e) {
                return "";
            }
        }

        @JavascriptInterface
        public void importBook() {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try {
                    startActivityForResult(i, REQ_IMPORT);
                } catch (ActivityNotFoundException e) {
                    toast("파일 선택 창을 열 수 없습니다.");
                }
            });
        }

        /** 가져온 교재를 파일로 내보내기(갤럭시탭 등 다른 기기로 옮길 때) */
        @JavascriptInterface
        public void exportBook() {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/octet-stream").putExtra(Intent.EXTRA_TITLE, "fpe-book.fpe");
                try {
                    startActivityForResult(i, REQ_EXPORT);
                } catch (ActivityNotFoundException e) {
                    toast("파일 저장 창을 열 수 없습니다.");
                }
            });
        }

        /** 첫 화면 동그라미 사진 고르기 */
        /** 글자 배율(%) */
        @JavascriptInterface
        public int zoom() {
            return getSharedPreferences("app", MODE_PRIVATE).getInt("zoom", 100);
        }

        @JavascriptInterface
        public void setZoom(int z) {
            final int v = Math.max(70, Math.min(200, z));
            getSharedPreferences("app", MODE_PRIVATE).edit().putInt("zoom", v).apply();
            runOnUiThread(() -> {
                if (web != null) web.getSettings().setTextZoom(v);
            });
        }

        @JavascriptInterface
        public void pickPhoto() {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "text/html", "application/octet-stream"});
                try {
                    startActivityForResult(i, REQ_PHOTO);
                } catch (ActivityNotFoundException e) {
                    toast("사진 선택 창을 열 수 없습니다.");
                }
            });
        }

        @JavascriptInterface
        public boolean copyText(String t) {
            try {
                ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("질문", t));
                return true;
            } catch (RuntimeException e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean deleteBook() {
            return book.delete();
        }

        @JavascriptInterface
        public boolean copyExport() {
            try (InputStream in = getAssets().open("export.txt")) {
                String t = new String(readAll(in), StandardCharsets.UTF_8).trim();
                ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                cm.setPrimaryClip(ClipData.newPlainText("교재저장", t));
                return true;
            } catch (IOException | RuntimeException e) {
                return false;
            }
        }

        @JavascriptInterface
        public void voiceSettings() {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent("com.android.settings.TTS_SETTINGS"));
                } catch (ActivityNotFoundException e) {
                    toast("음성 설정을 열 수 없습니다.");
                }
            });
        }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_PHOTO && res == RESULT_OK && data != null && data.getData() != null) {
            final Uri pu = data.getData();
            io.execute(() -> {
                File tmp = new File(getFilesDir(), "me.tmp"), me = new File(getFilesDir(), "me.img");
                boolean ok = false;
                try (InputStream in = getContentResolver().openInputStream(pu); OutputStream out = new FileOutputStream(tmp)) {
                    if (in != null) {
                        byte[] buf = new byte[65536];
                        int r;
                        long tot = 0;
                        while ((r = in.read(buf)) > 0 && (tot += r) < 30_000_000) out.write(buf, 0, r);
                        out.flush();
                        ok = tot > 0 && tot < 30_000_000;
                    }
                } catch (IOException | RuntimeException ignored) {
                }
                // 카드 파일(html)을 고르면 그 안의 꼬북이 그림(made by 표시)만 꺼낸다
                if (ok) {
                    byte[] b = new byte[1 << 20];
                    int n = 0, r;
                    try (InputStream in = new FileInputStream(tmp)) {
                        while (n < b.length && (r = in.read(b, n, b.length - n)) > 0) n += r;
                    } catch (IOException e) {
                        n = 0;
                    }
                    String head = new String(b, 0, Math.min(n, 2048), StandardCharsets.ISO_8859_1).toLowerCase(java.util.Locale.ROOT);
                    if (head.contains("<html") || head.contains("<!doctype")) {
                        java.util.regex.Matcher m = java.util.regex.Pattern.compile(
                                "<div class=\"mk\"><img src=\"data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)\"")
                                .matcher(new String(b, 0, n, StandardCharsets.ISO_8859_1));
                        ok = false;
                        if (m.find()) {
                            try (OutputStream o = new FileOutputStream(tmp)) {
                                o.write(android.util.Base64.decode(m.group(2), android.util.Base64.DEFAULT));
                                ok = true;
                            } catch (IOException | IllegalArgumentException ignored) {
                            }
                        }
                    }
                }
                ok = ok && tmp.renameTo(me);
                //noinspection ResultOfMethodCallIgnored
                tmp.delete();
                js("window.app&&app.photo(" + ok + ")");
            });
            return;
        }
        if (req == REQ_EXPORT) {
            if (res != RESULT_OK || data == null || data.getData() == null) return;
            final Uri eu = data.getData();
            js("window.app&&app.busy('내보내는 중…')");
            io.execute(() -> {
                int n = -1;
                try (OutputStream out = getContentResolver().openOutputStream(eu, "wt")) {
                    if (out != null) n = book.export(out);
                } catch (IOException | RuntimeException ignored) {
                }
                js("window.app&&app.exported&&app.exported(" + (n > 0) + "," + Math.max(n, 0) + ")");
            });
            return;
        }
        if (req != REQ_IMPORT || res != RESULT_OK || data == null || data.getData() == null) return;
        final Uri u = data.getData();
        js("window.app&&app.busy('가져오는 중…')");
        io.execute(() -> {
            File tmp = new File(getCacheDir(), "import.fpe");
            int n = -1;
            try (InputStream in = getContentResolver().openInputStream(u); OutputStream out = new FileOutputStream(tmp)) {
                if (in != null) {
                    byte[] buf = new byte[65536];
                    int r;
                    while ((r = in.read(buf)) > 0) out.write(buf, 0, r);
                    out.flush();
                    n = book.install(tmp);
                }
            } catch (IOException | RuntimeException ignored) {
            } finally {
                //noinspection ResultOfMethodCallIgnored
                tmp.delete();
            }
            js("window.app&&app.done(" + (n > 0) + "," + Math.max(n, 0) + ")");
        });
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        if (SpeakService.listener == this) SpeakService.listener = null;
        io.shutdown();
        super.onDestroy();
    }

    private void toast(String t) {
        runOnUiThread(() -> Toast.makeText(this, t, Toast.LENGTH_LONG).show());
    }

    static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int r;
        while ((r = in.read(buf)) > 0) b.write(buf, 0, r);
        return b.toByteArray();
    }
}
