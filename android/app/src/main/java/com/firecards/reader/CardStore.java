package com.firecards.reader;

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
    private final Context ctx;
    private final File dir;

    CardStore(Context ctx) {
        this.ctx = ctx;
        dir = new File(ctx.getFilesDir(), "cards");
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
                            .put("time", f.lastModified()));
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

    boolean delete(String name) {
        File f = file(name);
        return f != null && f.delete();
    }

    /** 카드 파일을 열면서 &lt;head&gt; 바로 뒤에 bridge.js 를 끼워 넣는다(원본 파일은 그대로 둔다). */
    InputStream openWithInjection(String name, byte[] script) throws IOException {
        File f = file(name);
        if (f == null) return null;
        BufferedInputStream in = new BufferedInputStream(new FileInputStream(f), 65536);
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
                if (importOne(cr, u, name)) ok.put(name);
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
