package io.pdfdogu.app;

import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * 기기 안에서만 열리는 아주 작은 웹 서버(127.0.0.1). 앱에 넣어 둔 웹 앱 파일을 웹뷰에 내어 준다.
 * 왜 서버인가: 웹 앱은 웹 일꾼(Web Worker)·웹어셈블리·IndexedDB 를 쓰므로 '보안 출처'가 필요한데,
 * 127.0.0.1 은 브라우저가 보안 출처로 다룬다. 파일을 그대로 주므로 웹에서 돌던 것과 같게 동작한다.
 * /__app/ 아래 주소는 저장·공유·백그라운드 알림을 앱에 부탁하는 창구이며, 웹뷰에만 알려 준 표(token)가 있어야 받는다.
 * 안드로이드 기능에 기대지 않는 순수 자바라 PC 에서도 시험할 수 있다.
 */
public final class LocalServer {
    public interface Assets { InputStream open(String path) throws IOException; }

    public interface Handler {
        /** 반환: JSON 문자열. 실패는 예외로. body 는 본문(length 바이트)을 차례로 읽는 흐름 — 큰 영상도 메모리에 다 올리지 않고 바로 옮겨 쓴다. */
        String handle(String action, Map<String, String> q, InputStream body, long length) throws Exception;
    }

    private final Assets assets;
    private final Handler handler;
    private final String token;
    private ServerSocket server;
    private int port;

    public LocalServer(Assets assets, Handler handler, String token) {
        this.assets = assets; this.handler = handler; this.token = token;
    }

    /** 고정 번호를 먼저 시도한다(출처가 같아야 저장해 둔 인식 결과를 다시 찾는다). 막혀 있으면 다음 번호. */
    public int start(int preferred) throws IOException {
        IOException last = null;
        for (int p = preferred; p < preferred + 20; p++) {
            try {
                server = new ServerSocket(p, 50, InetAddress.getByName("127.0.0.1"));
                port = p;
                break;
            } catch (IOException e) { last = e; }
        }
        if (server == null) throw last;
        Thread t = new Thread(this::loop, "local-server");
        t.setDaemon(true);
        t.start();
        return port;
    }

    public int port() { return port; }

    public void stop() { try { if (server != null) server.close(); } catch (IOException ignored) { } }

    private void loop() {
        while (!server.isClosed()) {
            try {
                Socket s = server.accept();
                Thread t = new Thread(() -> serve(s), "local-req");
                t.setDaemon(true);
                t.start();
            } catch (IOException e) {
                if (server.isClosed()) return;
            }
        }
    }

    private static String readLine(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int c;
        while ((c = in.read()) != -1) {
            if (c == '\n') break;
            if (c != '\r') b.write(c);
        }
        if (c == -1 && b.size() == 0) return null;
        return b.toString("ISO-8859-1");
    }

    private void serve(Socket s) {
        try (Socket sock = s) {
            sock.setSoTimeout(120000);
            InputStream in = sock.getInputStream();
            OutputStream out = new BufferedOutputStream(sock.getOutputStream(), 65536);
            String req = readLine(in);
            if (req == null) return;
            String[] parts = req.split(" ");
            if (parts.length < 2) return;
            String method = parts[0], target = parts[1];
            Map<String, String> headers = new HashMap<>();
            String line;
            while ((line = readLine(in)) != null && !line.isEmpty()) {
                int i = line.indexOf(':');
                if (i > 0) headers.put(line.substring(0, i).trim().toLowerCase(Locale.ROOT), line.substring(i + 1).trim());
            }
            String path = target, query = "";
            int qi = target.indexOf('?');
            if (qi >= 0) { path = target.substring(0, qi); query = target.substring(qi + 1); }
            path = URLDecoder.decode(path.replace("+", "%2B"), "UTF-8");

            if (path.startsWith("/__app/")) {
                String cl = headers.get("content-length");
                long n = cl == null ? 0 : Long.parseLong(cl);
                if (!token.equals(headers.get("x-app-token"))) { json(out, 403, "{\"ok\":false,\"error\":\"허용되지 않은 요청\"}"); return; }
                Bounded body = new Bounded(in, n);
                try {
                    String res = handler.handle(path.substring(7), parseQuery(query), body, n);
                    body.drain();
                    json(out, 200, res);
                } catch (Exception e) {
                    json(out, 500, "{\"ok\":false,\"error\":" + quote(String.valueOf(e.getMessage())) + "}");
                }
                return;
            }
            if (!"GET".equals(method) && !"HEAD".equals(method)) { simple(out, 405, "허용되지 않음"); return; }
            if (path.endsWith("/")) path += "index.html";
            String rel = path.substring(1);
            if (rel.contains("..") || rel.startsWith("/")) { simple(out, 400, "잘못된 경로"); return; }
            InputStream f;
            try { f = assets.open(rel); } catch (IOException e) { simple(out, 404, "없음"); return; }
            try (InputStream fin = f) {
                String head = "HTTP/1.1 200 OK\r\nContent-Type: " + mime(rel) +
                        "\r\nCache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n";
                out.write(head.getBytes(StandardCharsets.UTF_8));
                if ("GET".equals(method)) {
                    byte[] buf = new byte[65536];
                    int r;
                    while ((r = fin.read(buf)) > 0) out.write(buf, 0, r);
                }
            }
            out.flush();
        } catch (Exception ignored) {
            // 웹뷰가 연결을 먼저 끊는 등 — 다음 요청에는 영향 없음
        }
    }

    /** 본문 길이만큼만 읽게 하는 흐름(다음 요청 자료까지 읽지 않도록) */
    public static final class Bounded extends InputStream {
        private final InputStream in; private long left;
        Bounded(InputStream in, long n) { this.in = in; this.left = n; }
        @Override public int read() throws IOException { if (left <= 0) return -1; int c = in.read(); if (c >= 0) left--; return c; }
        @Override public int read(byte[] b, int o, int l) throws IOException {
            if (left <= 0) return -1;
            int r = in.read(b, o, (int) Math.min(l, left));
            if (r < 0) throw new IOException("본문이 끊김");
            left -= r; return r;
        }
        void drain() throws IOException { byte[] b = new byte[8192]; while (read(b, 0, b.length) > 0) { } }
        public long copyTo(OutputStream o) throws IOException {
            byte[] b = new byte[65536]; long t = 0; int r;
            while ((r = read(b, 0, b.length)) > 0) { o.write(b, 0, r); t += r; }
            if (left > 0) throw new IOException("본문이 끊김");
            return t;
        }
    }

    private static Map<String, String> parseQuery(String q) throws IOException {
        Map<String, String> m = new HashMap<>();
        if (q.isEmpty()) return m;
        for (String kv : q.split("&")) {
            int i = kv.indexOf('=');
            String k = i >= 0 ? kv.substring(0, i) : kv, v = i >= 0 ? kv.substring(i + 1) : "";
            m.put(URLDecoder.decode(k, "UTF-8"), URLDecoder.decode(v, "UTF-8"));
        }
        return m;
    }

    public static String quote(String s) {
        StringBuilder b = new StringBuilder("\"");
        for (char c : s.toCharArray()) {
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c < 0x20) b.append(String.format("\\u%04x", (int) c));
            else b.append(c);
        }
        return b.append('"').toString();
    }

    private static void json(OutputStream out, int code, String body) throws IOException {
        byte[] b = body.getBytes(StandardCharsets.UTF_8);
        out.write(("HTTP/1.1 " + code + " OK\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: " + b.length +
                "\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        out.write(b);
        out.flush();
    }

    private static void simple(OutputStream out, int code, String msg) throws IOException {
        byte[] b = msg.getBytes(StandardCharsets.UTF_8);
        out.write(("HTTP/1.1 " + code + " X\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: " + b.length +
                "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        out.write(b);
        out.flush();
    }

    static String mime(String p) {
        String e = p.substring(p.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        switch (e) {
            case "html": return "text/html; charset=utf-8";
            case "js": case "mjs": return "text/javascript; charset=utf-8";
            case "css": return "text/css; charset=utf-8";
            case "json": return "application/json; charset=utf-8";
            case "webmanifest": return "application/manifest+json";
            case "wasm": return "application/wasm";
            case "png": return "image/png";
            case "svg": return "image/svg+xml";
            case "ttf": return "font/ttf";
            case "otf": return "font/otf";
            case "md": case "txt": return "text/plain; charset=utf-8";
            default: return "application/octet-stream";
        }
    }
}
