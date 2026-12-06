package com.firecards.silgi;

import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayInputStream;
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
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** 앱 안에 복사해 둔 카드 HTML 파일들(파일 이름이 같으면 새 파일로 바꾼다). */
final class CardStore {
    private static final Pattern TITLE = Pattern.compile("<title>([^<]*)</title>", Pattern.CASE_INSENSITIVE);
    private static final Pattern HEAD = Pattern.compile("<head(\\s[^>]*)?>", Pattern.CASE_INSENSITIVE);
    private static final Pattern BRAND = Pattern.compile(
            "<div class=\"mk\"><img src=\"data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)\"");
    private final Context ctx;
    private final File dir;
    private final android.content.SharedPreferences cache;

    CardStore(Context ctx) {
        this.ctx = ctx;
        dir = new File(ctx.getFilesDir(), "cards");
        cache = ctx.getSharedPreferences("card_counts", Context.MODE_PRIVATE);
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
    }

    private File file(String name) {
        if (name == null || name.isEmpty() || name.contains("/") || name.contains("\\") || name.startsWith(".")) return null;
        File f = new File(dir, name);
        return f.isFile() ? f : null;
    }

    String list() {
        JSONArray a = new JSONArray();
        File[] fs = dir.listFiles();
        if (fs != null) {
            Arrays.sort(fs, (x, y) -> x.getName().compareTo(y.getName()));
            for (File f : fs) {
                if (!f.isFile() || f.getName().startsWith(".")) continue;
                try {
                    a.put(new JSONObject()
                            .put("name", f.getName())
                            .put("title", titleOf(f))
                            .put("size", f.length())
                            .put("time", f.lastModified())
                            .put("count", countCached(f)));
                } catch (JSONException ignored) {
                }
            }
        }
        return a.toString();
    }

    private static String titleOf(File f) {
        byte[] b = new byte[16384];
        int n = 0;
        try (InputStream in = new FileInputStream(f)) {
            int r;
            while (n < b.length && (r = in.read(b, n, b.length - n)) > 0) n += r;
        } catch (IOException e) {
            return f.getName();
        }
        Matcher m = TITLE.matcher(new String(b, 0, n, StandardCharsets.UTF_8));
        if (m.find()) {
            String t = m.group(1).trim();
            if (!t.isEmpty()) return t;
        }
        return f.getName().replaceAll("\\.html?$", "");
    }

    /** 카드 수(const D=[[…]] 의 항목 수). 파일 크기·시각이 같으면 저장해 둔 값을 쓴다. */
    private int countCached(File f) {
        String key = f.getName(), sig = f.length() + ":" + f.lastModified();
        String v = cache.getString(key, null);
        if (v != null && v.startsWith(sig + "=")) {
            try {
                return Integer.parseInt(v.substring(sig.length() + 1));
            } catch (NumberFormatException ignored) {
            }
        }
        int n = countCards(f);
        cache.edit().putString(key, sig + "=" + n).apply();
        return n;
    }

    /** 바이트 단위로 훑어 const D=[[ 의 맨 바깥 항목 수를 센다(따옴표 안 글자·이스케이프는 건너뜀). */
    static int countCards(File f) {
        byte[] key = "const D=[[".getBytes(StandardCharsets.US_ASCII);
        try (InputStream in = new BufferedInputStream(new FileInputStream(f), 1 << 16)) {
            int m = 0, c;
            while ((c = in.read()) >= 0) {
                if (c == key[m]) {
                    if (++m == key.length) break;
                } else {
                    m = c == key[0] ? 1 : 0;
                }
            }
            if (m != key.length) return 0;
            int depth = 2, n = 1; // 바깥 [ 와 첫 항목 [ 를 이미 읽음
            boolean q = false, esc = false;
            while ((c = in.read()) >= 0) {
                if (q) {
                    if (esc) esc = false;
                    else if (c == '\\') esc = true;
                    else if (c == '"') q = false;
                    continue;
                }
                if (c == '"') q = true;
                else if (c == '[') depth++;
                else if (c == ']') {
                    if (--depth == 0) return n;
                } else if (c == ',' && depth == 1) n++;
            }
        } catch (IOException ignored) {
        }
        return 0;
    }

    /** 카드 파일 앞부분의 꼬북이 그림(made by 표시)을 꺼내 앱 안에 저장한다. 그림은 앱에 넣지 않고 사용자의 카드 파일에서만 가져온다. */
    File brand() {
        File out = new File(ctx.getFilesDir(), "brand.img");
        if (out.isFile() && out.length() > 0) return out;
        File[] fs = dir.listFiles();
        if (fs == null) return null;
        for (File f : fs) {
            if (!f.isFile() || f.getName().startsWith(".")) continue;
            if (extractBrand(f, out)) return out;
        }
        return null;
    }

    void refreshBrand(String name) {
        File f = file(name);
        if (f != null) extractBrand(f, new File(ctx.getFilesDir(), "brand.img"));
    }

    private static boolean extractBrand(File f, File out) {
        byte[] b = new byte[1 << 20];
        int n = 0, r;
        try (InputStream in = new FileInputStream(f)) {
            while (n < b.length && (r = in.read(b, n, b.length - n)) > 0) n += r;
        } catch (IOException e) {
            return false;
        }
        Matcher m = BRAND.matcher(new String(b, 0, n, StandardCharsets.ISO_8859_1));
        if (!m.find()) return false;
        try (OutputStream o = new FileOutputStream(out)) {
            o.write(android.util.Base64.decode(m.group(2), android.util.Base64.DEFAULT));
            return true;
        } catch (IOException | IllegalArgumentException e) {
            return false;
        }
    }

    boolean delete(String name) {
        File f = file(name);
        if (f == null) return false;
        for (String part : new String[]{"", "ck"}) {
            File ix = indexFile(name, part);
            if (ix != null) {
                //noinspection ResultOfMethodCallIgnored
                ix.delete();
            }
        }
        return f.delete();
    }

    /** 카드 파일 원본(연결 스크립트를 넣지 않은 것). 첫 화면이 검색·랜덤 듣기용 목록을 만들 때 읽는다. */
    InputStream openRaw(String name) throws IOException {
        File f = file(name);
        return f == null ? null : new BufferedInputStream(new FileInputStream(f), 65536);
    }

    // ── 첫 화면의 통합 검색·랜덤 듣기용 목록(카드 파일마다 한 번 만들어 저장) ──
    // part: "" = 검색·듣기 목록, "ck" = Claude 질문용(개념 인덱스 등). 필요할 때만 읽도록 따로 둔다.
    private File indexFile(String name, String part) {
        if (name == null || name.isEmpty() || name.contains("/") || name.contains("\\") || name.startsWith(".")) return null;
        if (part == null || !part.matches("[a-z]{0,8}")) return null;
        File d = new File(ctx.getFilesDir(), "index");
        //noinspection ResultOfMethodCallIgnored
        d.mkdirs();
        return new File(d, name + (part.isEmpty() ? "" : "." + part) + ".json");
    }

    private File indexFile(String name) {
        return indexFile(name, "");
    }

    boolean saveIndex(String name, String sig, String json) {
        return saveIndex(name, "", sig, json);
    }

    String loadIndex(String name, String sig) {
        return loadIndex(name, "", sig);
    }

    /** 첫 줄에 파일 표시(크기:시각)를 적고 그 아래에 목록을 저장한다. */
    boolean saveIndex(String name, String part, String sig, String json) {
        File out = indexFile(name, part);
        if (out == null || file(name) == null || sig == null || json == null) return false;
        File tmp = new File(out.getPath() + ".tmp");
        try (OutputStream o = new FileOutputStream(tmp)) {
            o.write((sig + "\n").getBytes(StandardCharsets.UTF_8));
            o.write(json.getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
            return false;
        }
        return tmp.renameTo(out);
    }

    /** 저장한 목록. 카드 파일이 바뀌었으면(표시가 다르면) 빈 글자. */
    String loadIndex(String name, String part, String sig) {
        File f = indexFile(name, part);
        if (f == null || !f.isFile() || sig == null) return "";
        try (InputStream in = new FileInputStream(f)) {
            String s = new String(MainActivity.readAll(in), StandardCharsets.UTF_8);
            int nl = s.indexOf('\n');
            if (nl < 0 || !s.substring(0, nl).equals(sig)) return "";
            return s.substring(nl + 1);
        } catch (IOException e) {
            return "";
        }
    }

    boolean hasIndex(String name, String sig) {
        File f = indexFile(name);
        if (f == null || !f.isFile() || sig == null) return false;
        byte[] want = (sig + "\n").getBytes(StandardCharsets.UTF_8), got = new byte[want.length];
        try (InputStream in = new FileInputStream(f)) {
            int n = 0, r;
            while (n < got.length && (r = in.read(got, n, got.length - n)) > 0) n += r;
            return n == got.length && Arrays.equals(want, got);
        } catch (IOException e) {
            return false;
        }
    }

    /** 카드 파일을 열면서 &lt;head&gt; 바로 뒤에 bridge.js 를 끼워 넣는다(원본 파일은 그대로 둔다). */
    InputStream openWithInjection(String name, byte[] script) throws IOException {
        File f = file(name);
        if (f == null) return null;
        return inject(new FileInputStream(f), script);
    }

    /** HTML 의 <head> 바로 뒤(없으면 맨 앞)에 스크립트를 끼워 넣는다. */
    static InputStream inject(InputStream raw, byte[] script) throws IOException {
        BufferedInputStream in = new BufferedInputStream(raw, 65536);
        byte[] head = new byte[65536];
        int n = 0, r;
        while (n < head.length && (r = in.read(head, n, head.length - n)) > 0) n += r;
        // 바이트 위치를 그대로 쓰기 위해 ISO-8859-1 로 읽는다(1바이트 = 1글자)
        Matcher m = HEAD.matcher(new String(head, 0, n, StandardCharsets.ISO_8859_1));
        int at = m.find() ? m.end() : 0;
        byte[] open = "<script>".getBytes(StandardCharsets.UTF_8);
        byte[] close = "</script>".getBytes(StandardCharsets.UTF_8);
        List<InputStream> parts = Arrays.asList(
                new ByteArrayInputStream(head, 0, at),
                new ByteArrayInputStream(open),
                new ByteArrayInputStream(script),
                new ByteArrayInputStream(close),
                new ByteArrayInputStream(head, at, n - at),
                in);
        return new SequenceInputStream(Collections.enumeration(parts));
    }

    /** 고른 파일들을 복사한다. 결과: {"ok":[이름…],"bad":[이름…]} */
    String importAll(List<Uri> uris) {
        JSONArray ok = new JSONArray(), bad = new JSONArray();
        ContentResolver cr = ctx.getContentResolver();
        for (Uri u : uris) {
            String name = displayName(cr, u);
            try {
                if (importOne(cr, u, name)) {
                    ok.put(name);
                    refreshBrand(name); // 새로 가져온 카드의 그림으로 바꾼다
                }
                else bad.put(name);
            } catch (IOException | RuntimeException e) {
                bad.put(name);
            }
        }
        try {
            return new JSONObject().put("ok", ok).put("bad", bad).toString();
        } catch (JSONException e) {
            return "{\"ok\":[],\"bad\":[]}";
        }
    }

    private boolean importOne(ContentResolver cr, Uri u, String name) throws IOException {
        File tmp = new File(dir, ".tmp_" + System.nanoTime());
        boolean looksHtml = false;
        try (InputStream in = cr.openInputStream(u); OutputStream out = new FileOutputStream(tmp)) {
            if (in == null) return false;
            byte[] buf = new byte[65536];
            int r;
            boolean first = true;
            while ((r = in.read(buf)) > 0) {
                if (first) {
                    String s = new String(buf, 0, Math.min(r, 4096), StandardCharsets.UTF_8).toLowerCase(Locale.ROOT);
                    looksHtml = s.contains("<html") || s.contains("<!doctype html");
                    first = false;
                }
                out.write(buf, 0, r);
            }
        }
        if (!looksHtml) {
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
            return false;
        }
        File dst = new File(dir, name);
        if (dst.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dst.delete();
        }
        return tmp.renameTo(dst);
    }

    private static String displayName(ContentResolver cr, Uri u) {
        String n = null;
        try (Cursor c = cr.query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) n = c.getString(0);
        } catch (RuntimeException ignored) {
        }
        if (n == null || n.trim().isEmpty()) n = "카드_" + System.currentTimeMillis();
        n = n.trim().replaceAll("[/\\\\:*?\"<>|\\u0000-\\u001f]", "_");
        if (n.startsWith(".")) n = "_" + n.substring(1);
        if (!n.toLowerCase(Locale.ROOT).matches(".*\\.html?$")) n = n + ".html";
        return n;
    }
}
