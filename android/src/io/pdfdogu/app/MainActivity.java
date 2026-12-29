package io.pdfdogu.app;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.Map;
import java.util.UUID;

/**
 * 앱 화면: 웹뷰 하나에 앱 안에 넣어 둔 웹 앱(assets/www)을 띄운다. 인터넷은 쓰지 않는다.
 * 파일은 기기 안 서버(127.0.0.1, LocalServer)로 내어 주고, 저장·공유·백그라운드 알림은 /__app/ 요청으로 받아 처리한다.
 */
public class MainActivity extends Activity {
    static final int PORT = 18765; // 고정: 출처가 같아야 저장해 둔 인식 결과(IndexedDB)를 다시 찾는다
    private static final int REQ_FILE = 1, REQ_TRASH = 3, REQ_CAMERA = 4;

    private WebView web;
    private LocalServer server;
    private final String token = UUID.randomUUID().toString();
    private ValueCallback<Uri[]> fileCb;
    private String origin;
    private final java.util.LinkedHashSet<Uri> picked = new java.util.LinkedHashSet<>(); // 고른 파일들(기존 사진 삭제에 씀)
    private volatile java.util.concurrent.ArrayBlockingQueue<Boolean> trashWait; // 휴지통 확인 창의 답을 기다리는 곳

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().setStatusBarColor(Color.parseColor("#1F3A5F"));
        server = new LocalServer(p -> getAssets().open("www/" + p), this::handle, token);
        int port;
        try { port = server.start(PORT); } catch (Exception e) { throw new RuntimeException("앱 안 서버를 열지 못했습니다", e); }

        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setBuiltInZoomControls(false);
        // 화면이 꺼지거나 다른 앱이 앞에 있어도 웹뷰 처리 과정을 낮은 순위로 내리지 않는다(백그라운드 인식)
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        web.addJavascriptInterface(new Bridge(token), "PdfApp");
        origin = "http://127.0.0.1:" + port;
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 2);
        if (b != null) web.restoreState(b); else web.loadUrl(origin + "/");
        if (b != null && web.getUrl() == null) web.loadUrl(origin + "/");
    }

    // (이름 없는 클래스는 d8 8.2.2 가 내부 오류로 변환하지 못해 이름 붙은 클래스로 둔다)
    final class Client extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (u.toString().startsWith(origin)) return false;
            try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
            return true; // 바깥 주소는 기기의 브라우저로
        }
        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            // 웹뷰 처리 과정이 메모리 부족 등으로 끝나면 화면을 새로 만든다(끝낸 쪽은 저장되어 [이어서 하기]로 이어짐)
            recreate();
            return true;
        }
    }

    private android.webkit.PermissionRequest camAsk; // 안드로이드 권한 창의 답을 기다리는 카메라 요청

    /** 웹뷰의 카메라 요청에 답한다. 앱 안 화면이 카메라만 달라고 할 때만 허용(마이크 등은 거절) */
    private void answerCam(android.webkit.PermissionRequest r, boolean yes) {
        if (yes) r.grant(new String[]{android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE}); else r.deny();
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] names, int[] res) {
        if (req != REQ_CAMERA || camAsk == null) return;
        android.webkit.PermissionRequest r = camAsk;
        camAsk = null;
        answerCam(r, checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED);
    }

    final class Chrome extends WebChromeClient {
        @Override public void onPermissionRequest(android.webkit.PermissionRequest r) {
            String from = String.valueOf(r.getOrigin());
            boolean mine = from.equals(origin) || from.equals(origin + "/");
            String[] want = r.getResources();
            if (!mine || want.length != 1 || !android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(want[0])) { r.deny(); return; }
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) { answerCam(r, true); return; }
            if (camAsk != null) camAsk.deny();
            camAsk = r;
            requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
        }
        @Override public void onPermissionRequestCanceled(android.webkit.PermissionRequest r) { if (camAsk == r) camAsk = null; }
        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            if (fileCb != null) fileCb.onReceiveValue(null);
            fileCb = cb;
            Intent i = p.createIntent();
            if (p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            try { startActivityForResult(i, REQ_FILE); } catch (Exception e) { fileCb = null; return false; }
            return true;
        }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == REQ_TRASH) {
            java.util.concurrent.ArrayBlockingQueue<Boolean> w = trashWait;
            if (w != null) w.offer(res == RESULT_OK);
            return;
        }
        if (req != REQ_FILE || fileCb == null) { super.onActivityResult(req, res, data); return; }
        Uri[] out = null;
        if (res == RESULT_OK && data != null) {
            ClipData c = data.getClipData();
            if (c != null) {
                out = new Uri[c.getItemCount()];
                for (int i = 0; i < out.length; i++) out[i] = c.getItemAt(i).getUri();
            } else if (data.getData() != null) out = new Uri[]{data.getData()};
        }
        if (out != null) synchronized (picked) { picked.addAll(java.util.Arrays.asList(out)); }
        fileCb.onReceiveValue(out);
        fileCb = null;
    }

    /**
     * 고른 파일의 주소를 휴지통 요청에 쓸 수 있는 미디어 저장소 주소로 바꾼다. 바꿀 수 없으면 null(지우지 않음).
     * 사진 선택기 주소(…/com.android.providers.media.photopicker/media/번호)의 번호는 기기 안 사진의 미디어 번호다
     * — 공식 문서에 적힌 규칙은 아니므로, 확인 창에 뜨는 사진을 사용자가 보고 정하고 완전 삭제가 아닌 휴지통을 쓴다.
     */
    private Uri mediaUri(Uri u) {
        try {
            String a = String.valueOf(u.getAuthority());
            java.util.List<String> seg = u.getPathSegments();
            String last = u.getLastPathSegment();
            Uri images = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
            if (a.equals(MediaStore.AUTHORITY)) {
                if (last == null || !last.matches("\\d+")) return null;
                if (seg.get(0).startsWith("picker"))
                    return seg.contains("com.android.providers.media.photopicker") ? android.content.ContentUris.withAppendedId(images, Long.parseLong(last)) : null;
                return seg.contains("images") ? u.buildUpon().clearQuery().build() : null;
            }
            if (a.equals("com.android.providers.media.documents") && last != null && last.matches("image:\\d+"))
                return android.content.ContentUris.withAppendedId(images, Long.parseLong(last.substring(6)));
            if (android.provider.DocumentsContract.isDocumentUri(this, u)) return MediaStore.getMediaUri(this, u);
        } catch (Exception ignored) { }
        return null;
    }

    /** 이름과 크기가 모두 같은 고른 파일을 찾는다. 둘 이상이면 어느 것인지 알 수 없으므로 null */
    private Uri findPicked(String name, long size) {
        java.util.List<Uri> all;
        synchronized (picked) { all = new java.util.ArrayList<>(picked); }
        Uri hit = null;
        for (Uri u : all) {
            try (android.database.Cursor c = getContentResolver().query(u, new String[]{android.provider.OpenableColumns.DISPLAY_NAME, android.provider.OpenableColumns.SIZE}, null, null, null)) {
                if (c == null || !c.moveToFirst() || !name.equals(c.getString(0)) || c.getLong(1) != size) continue;
                if (hit != null) return null;
                hit = u;
            } catch (Exception ignored) { }
        }
        return hit;
    }

    /** 기존 사진을 휴지통으로: 안드로이드의 확인 창을 띄우고 답을 기다린다. list = [{name, size}] */
    private synchronized String trash(String list) throws Exception {
        if (Build.VERSION.SDK_INT < 30) return "{\"ok\":true,\"done\":0,\"why\":\"old\"}";
        org.json.JSONArray l = new org.json.JSONArray(list);
        java.util.LinkedHashSet<Uri> us = new java.util.LinkedHashSet<>();
        for (int i = 0; i < l.length(); i++) {
            Uri p = findPicked(l.getJSONObject(i).getString("name"), l.getJSONObject(i).getLong("size"));
            Uri m = p == null ? null : mediaUri(p);
            if (m != null) us.add(m);
        }
        if (us.isEmpty()) return "{\"ok\":true,\"done\":0,\"why\":\"unknown\"}";
        android.app.PendingIntent pi = MediaStore.createTrashRequest(getContentResolver(), us, true);
        java.util.concurrent.ArrayBlockingQueue<Boolean> w = new java.util.concurrent.ArrayBlockingQueue<>(1);
        trashWait = w;
        runOnUiThread(() -> {
            try { startIntentSenderForResult(pi.getIntentSender(), REQ_TRASH, null, 0, 0, 0); } catch (Exception e) { w.offer(false); }
        });
        Boolean yes = w.poll(5, java.util.concurrent.TimeUnit.MINUTES);
        trashWait = null;
        return "{\"ok\":true,\"done\":" + (Boolean.TRUE.equals(yes) ? us.size() : 0) + ",\"why\":\"" + (Boolean.TRUE.equals(yes) ? "" : "no") + "\"}";
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else moveTaskToBack(true); // 앱을 닫지 않고 뒤로 보낸다(인식 중이면 계속)
    }

    @Override
    protected void onDestroy() {
        WorkService.stop(this);
        server.stop();
        web.destroy();
        super.onDestroy();
    }

    /** /__app/ 요청 처리(기기 안 서버의 요청 스레드에서 불림) */
    private String handle(String act, Map<String, String> q, java.io.InputStream body, long len) throws Exception {
        switch (act) {
            case "info": {
                String v = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
                return "{\"ok\":true,\"version\":" + LocalServer.quote(v) + "}";
            }
            case "save": {
                if (len <= 0) throw new Exception("저장할 내용이 비어 있습니다");
                String name = safeName(q.get("name"));
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                String type = q.containsKey("type") ? q.get("type") : "application/pdf";
                boolean pic = type.startsWith("image/"); // 사진은 갤러리에 보이도록 사진 폴더에
                cv.put(MediaStore.MediaColumns.MIME_TYPE, type);
                cv.put(MediaStore.MediaColumns.RELATIVE_PATH, pic ? "Pictures/PDF도구" : "Download/PDF도구");
                Uri u = getContentResolver().insert(pic ? MediaStore.Images.Media.EXTERNAL_CONTENT_URI : MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (u == null) throw new Exception("저장 폴더에 파일을 만들지 못했습니다");
                try (OutputStream o = getContentResolver().openOutputStream(u)) { ((LocalServer.Bounded) body).copyTo(o); }
                catch (Exception e) { getContentResolver().delete(u, null, null); throw e; } // 덜 쓴 파일은 남기지 않음
                return "{\"ok\":true,\"path\":" + LocalServer.quote((pic ? "갤러리/PDF도구/" : "다운로드/PDF도구/") + name) + "}";
            }
            case "share": {
                String name = safeName(q.get("name"));
                File dir = new File(getCacheDir(), "share");
                dir.mkdirs();
                File f = new File(dir, name);
                try (FileOutputStream o = new FileOutputStream(f)) { ((LocalServer.Bounded) body).copyTo(o); }
                Uri u = Uri.parse("content://" + ShareProvider.AUTH + "/" + Uri.encode(name));
                Intent i = new Intent(Intent.ACTION_SEND)
                        .setType(q.containsKey("type") ? q.get("type") : "application/pdf")
                        .putExtra(Intent.EXTRA_STREAM, u)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                i.setClipData(ClipData.newRawUri(name, u));
                runOnUiThread(() -> startActivity(Intent.createChooser(i, "공유")));
                return "{\"ok\":true}";
            }
            case "trash": {
                if (len <= 0 || len > 1000000) throw new Exception("잘못된 요청");
                java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream();
                ((LocalServer.Bounded) body).copyTo(o);
                return trash(o.toString("UTF-8"));
            }
            case "bg": {
                if ("1".equals(q.get("on"))) WorkService.update(this, q.get("title"), q.get("text"));
                else WorkService.stop(this);
                return "{\"ok\":true}";
            }
            default:
                throw new Exception("모르는 요청: " + act);
        }
    }

    /** 웹뷰에 window.PdfApp 으로 넣는 것: 앱 안인지 알리고, /__app/ 요청에 쓸 표(token)를 준다 */
    public static final class Bridge {
        private final String t;
        Bridge(String t) { this.t = t; }
        @JavascriptInterface public String token() { return t; }
    }

    private static String safeName(String n) {
        if (n == null || n.trim().isEmpty()) n = "결과.pdf";
        return n.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_");
    }
}
