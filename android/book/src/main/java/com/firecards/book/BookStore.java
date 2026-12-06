package com.firecards.book;

import android.content.Context;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Properties;

/**
 * 웹 교재 묶음(사용자가 자기 로그인으로 내보낸 .fpe 파일)을 풀어 두고 경로별로 내어 준다.
 * 묶음 형식: 첫 줄 "FPE1", 그 뒤로 [경로 TAB 형식 TAB 바이트수 줄바꿈][내용 바이트] 가 되풀이된다.
 */
final class BookStore {
    static final String MAGIC = "FPE1";
    private final File dir, tmpDir, index;
    private Properties map;

    BookStore(Context ctx) {
        dir = new File(ctx.getFilesDir(), "fpe");
        tmpDir = new File(ctx.getFilesDir(), "fpe.tmp");
        index = new File(dir, ".index");
    }

    static boolean isBundle(byte[] head, int n) {
        return n >= 5 && new String(head, 0, 5, StandardCharsets.US_ASCII).equals(MAGIC + "\n");
    }

    synchronized boolean has() {
        return load().getProperty("/study") != null || load().getProperty("/cards") != null;
    }

    synchronized long time() {
        return index.lastModified();
    }

    private Properties load() {
        if (map != null) return map;
        map = new Properties();
        if (index.isFile()) {
            try (InputStream in = new FileInputStream(index)) {
                map.load(new java.io.InputStreamReader(in, StandardCharsets.UTF_8));
            } catch (IOException ignored) {
            }
        }
        return map;
    }

    /** 묶음 파일을 새로 푼다(다 풀린 뒤에만 예전 것과 바꾼다). 풀린 항목 수, 실패하면 -1. */
    synchronized int install(File bundle) {
        deleteTree(tmpDir);
        //noinspection ResultOfMethodCallIgnored
        tmpDir.mkdirs();
        Properties m = new Properties();
        int count = 0;
        try (InputStream in = new BufferedInputStream(new FileInputStream(bundle), 65536)) {
            String magic = line(in);
            if (!MAGIC.equals(magic)) return -1;
            byte[] buf = new byte[65536];
            for (String h; (h = line(in)) != null; ) {
                if (h.isEmpty()) continue;
                String[] f = h.split("\t", -1);
                if (f.length < 3 || !f[0].startsWith("/")) return -1;
                long len = Long.parseLong(f[2]);
                String file = "f" + (count++);
                try (OutputStream out = new FileOutputStream(new File(tmpDir, file))) {
                    while (len > 0) {
                        int r = in.read(buf, 0, (int) Math.min(buf.length, len));
                        if (r < 0) return -1;
                        out.write(buf, 0, r);
                        len -= r;
                    }
                }
                m.setProperty(f[0], file + "\t" + (f[1].isEmpty() ? "application/octet-stream" : f[1]));
            }
            if (m.getProperty("/study") == null && m.getProperty("/cards") == null) return -1;
            try (OutputStream out = new FileOutputStream(new File(tmpDir, ".index"))) {
                m.store(new java.io.OutputStreamWriter(out, StandardCharsets.UTF_8), "fpe");
            }
        } catch (IOException | RuntimeException e) {
            return -1;
        }
        deleteTree(dir);
        if (!tmpDir.renameTo(dir)) return -1;
        map = null;
        return count;
    }

    /** 가져온 교재를 다시 묶음 파일(FPE1)로 써 낸다(다른 기기로 옮길 때). 써 낸 항목 수, 실패하면 -1. */
    synchronized int export(OutputStream raw) {
        Properties m = load();
        if (m.isEmpty()) return -1;
        int count = 0;
        try (OutputStream out = new java.io.BufferedOutputStream(raw, 65536)) {
            out.write((MAGIC + "\n").getBytes(StandardCharsets.US_ASCII));
            byte[] buf = new byte[65536];
            java.util.List<String> keys = new java.util.ArrayList<>(m.stringPropertyNames());
            java.util.Collections.sort(keys);
            for (String path : keys) {
                String v = m.getProperty(path);
                int t = v.indexOf('\t');
                File f = new File(dir, t < 0 ? v : v.substring(0, t));
                if (!f.isFile()) continue;
                String type = t < 0 ? "" : v.substring(t + 1);
                out.write((path + "\t" + type + "\t" + f.length() + "\n").getBytes(StandardCharsets.UTF_8));
                try (InputStream in = new FileInputStream(f)) {
                    for (int r; (r = in.read(buf)) > 0; ) out.write(buf, 0, r);
                }
                count++;
            }
            out.flush();
        } catch (IOException | RuntimeException e) {
            return -1;
        }
        return count;
    }

    synchronized boolean delete() {
        deleteTree(dir);
        map = null;
        return !dir.exists();
    }

    /** 경로에 맞는 항목: [형식, 파일]. 없으면 null. */
    synchronized Object[] find(String path) {
        String v = load().getProperty(path);
        if (v == null) return null;
        int t = v.indexOf('\t');
        File f = new File(dir, v.substring(0, t));
        return f.isFile() ? new Object[]{v.substring(t + 1), f} : null;
    }

    private static String line(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int c;
        while ((c = in.read()) >= 0 && c != '\n') b.write(c);
        if (c < 0 && b.size() == 0) return null;
        return b.toString("UTF-8");
    }

    private static void deleteTree(File f) {
        File[] k = f.listFiles();
        if (k != null) for (File x : k) deleteTree(x);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }
}
