package com.firecards.reader;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * 카드 읽기를 화면과 따로 맡는 포그라운드 서비스.
 * 카드 화면(WebView)은 읽을 목록만 넘기고, 순서·쉬기·다음 카드는 여기서 안드로이드 음성 엔진(TTS)으로 처리한다.
 * 그래서 화면이 꺼지거나 앱이 뒤로 가도 읽기가 이어진다.
 */
public class ReaderService extends Service implements TextToSpeech.OnInitListener,
        AudioManager.OnAudioFocusChangeListener {

    public interface Listener {
        /** 연속 듣기 진행 상황(JSON). */
        void onReaderEvent(String json);

        /** 한 문장 읽기(🔊 질문/답 버튼)의 시작·끝. */
        void onSingleEvent(String id, String type);
    }

    static final String ACT_PLAY = "com.firecards.reader.PLAY";
    static final String ACT_SINGLE = "com.firecards.reader.SINGLE";
    static final String ACT_STOP = "com.firecards.reader.STOP";
    static final String ACT_CLOSE = "com.firecards.reader.CLOSE";
    static final String ACT_TOGGLE = "com.firecards.reader.TOGGLE";
    static final String ACT_NEXT = "com.firecards.reader.NEXT";
    static final String ACT_PREV = "com.firecards.reader.PREV";
    static final String ACT_RATE = "com.firecards.reader.RATE";

    private static final String CHANNEL = "reading";
    private static final int NOTI_ID = 7;
    private static final String BREAK = "\u0001"; // 문장 안 300ms 쉬기 표시
    private static final String TAG_SINGLE_PREFIX = "x";

    // 화면 쪽과 주고받는 값(같은 프로세스 안이므로 static 으로 넘긴다: 목록이 커서 Intent 에 싣지 않는다)
    static volatile Listener listener;
    static volatile String pendingPlay;
    static volatile String pendingSingleId, pendingSingleText;
    static volatile float pendingRate = 1f;
    private static volatile ReaderService instance;
    private static volatile String stateSnap = "{\"active\":false}";

    private final Handler main = new Handler(Looper.getMainLooper());
    private TextToSpeech tts;
    private boolean ttsReady;
    private final List<Runnable> afterInit = new ArrayList<>();

    private AudioManager audio;
    private AudioFocusRequest focusReq;
    private boolean hasFocus, resumeOnGain;
    private AudioAttributes attrs;
    private AudioTrack keepAlive;
    private PowerManager.WakeLock wake;
    private MediaSession session;
    private boolean noisyRegistered, foreground;

    // 연속 듣기 목록
    private static final class Unit {
        String t;
        int p;
        String e;
    }

    private static final class Card {
        String id, pos, name;
        int np;
        List<Unit> u = new ArrayList<>();
    }

    private List<Card> cards;
    private String title = "", page = "";
    private String markKey = ""; // 첫 화면 「전체 순서대로」: 읽는 카드를 적어 두었다가 다음에 거기서 이어 읽는다
    private long run; // 화면이 보낸 읽기 번호(이전 읽기의 늦은 신호를 거르는 데 쓴다)
    private float rate = 1f;
    private int gen; // 멈춤·건너뛰기 때마다 올려서 이전 콜백을 무시한다
    private int cur = -1, curUnit = 0, enqueuedTo = -1;
    private String finalId;
    private String curEv = "";
    private int lastStartKey = -1;
    private boolean playing, paused;

    // 한 문장 읽기
    private String singleId;
    private String singleLastUtt;

    static ReaderService get() {
        return instance;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        audio = (AudioManager) getSystemService(AUDIO_SERVICE);
        attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build();
        focusReq = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(attrs)
                .setOnAudioFocusChangeListener(this, main)
                .setWillPauseWhenDucked(false)
                .build();
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "cards:reading");
        wake.setReferenceCounted(false);
        createChannel();
        session = new MediaSession(this, "cards");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { resume(); }
            @Override public void onPause() { pause(); }
            @Override public void onSkipToNext() { next(); }
            @Override public void onSkipToPrevious() { prev(); }
            @Override public void onStop() { stopAll(true); }
        }, main);
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        session.setSessionActivity(PendingIntent.getActivity(this, 1, open,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        tts = new TextToSpeech(this, this);
    }

    @Override
    public void onInit(int status) {
        main.post(() -> {
            if (status != TextToSpeech.SUCCESS || tts == null) {
                emit(ev("err").put2("msg", "음성 엔진을 시작하지 못했습니다. 설정 > 텍스트 음성 변환을 확인하세요."));
                afterInit.clear();
                stopAll(true); // 다음에 누르면 처음부터 다시 연결한다
                return;
            }
            int r = tts.setLanguage(Locale.KOREAN);
            if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
                String w = "한국어 음성이 없습니다. 설정 > 텍스트 음성 변환에서 한국어 음성 데이터를 설치하세요.";
                emit(ev("warn").put2("msg", w));
                android.widget.Toast.makeText(this, w, android.widget.Toast.LENGTH_LONG).show();
            }
            tts.setAudioAttributes(attrs);
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String id) { main.post(() -> uttStart(id)); }
                @Override public void onDone(String id) { main.post(() -> uttDone(id)); }
                @Override public void onError(String id) { main.post(() -> uttDone(id)); }
                @Override public void onError(String id, int code) { main.post(() -> uttDone(id)); }
                @Override public void onStop(String id, boolean interrupted) { /* gen 으로 거른다 */ }
            });
            ttsReady = true;
            for (Runnable x : afterInit) x.run();
            afterInit.clear();
        });
    }

    void whenReady(Runnable r) {
        if (ttsReady) r.run();
        else afterInit.add(r);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String a = intent == null ? null : intent.getAction();
        if (ACT_PLAY.equals(a)) {
            goForeground(); // 5초 안에 알림을 띄워야 한다
            final String json = pendingPlay;
            pendingPlay = null;
            if (json != null) whenReady(() -> startList(json));
        } else if (ACT_SINGLE.equals(a)) {
            final String id = pendingSingleId, text = pendingSingleText;
            final float r = pendingRate;
            if (id != null) whenReady(() -> speakSingle(id, text, r));
        } else if (ACT_STOP.equals(a)) {
            stopAll(false);
        } else if (ACT_CLOSE.equals(a)) {
            stopAll(true);
        } else if (ACT_TOGGLE.equals(a)) {
            toggle();
        } else if (ACT_NEXT.equals(a)) {
            next();
        } else if (ACT_PREV.equals(a)) {
            prev();
        } else if (ACT_RATE.equals(a)) {
            setRate(pendingRate);
        }
        if (!foreground && !playing && !paused && singleId == null) {
            // 할 일이 없으면 오래 남지 않게 한다
            main.postDelayed(this::stopIfIdle, 60_000);
        }
        return START_NOT_STICKY;
    }

    private void stopIfIdle() {
        if (!playing && !paused && singleId == null && !foreground) stopSelf();
    }

    // ───────────── 연속 듣기 ─────────────

    private void startList(String json) {
        List<Card> list = new ArrayList<>();
        try {
            JSONObject o = new JSONObject(json);
            title = o.optString("title", "");
            page = o.optString("page", "");
            run = o.optLong("run", 0);
            markKey = o.optString("mark", "");
            rate = (float) o.optDouble("rate", 1.0);
            JSONArray cs = o.getJSONArray("cards");
            for (int i = 0; i < cs.length(); i++) {
                JSONObject c = cs.getJSONObject(i);
                Card k = new Card();
                k.id = c.optString("id");
                k.pos = c.optString("pos");
                k.name = c.optString("name");
                k.np = c.optInt("np", 1);
                JSONArray us = c.getJSONArray("u");
                for (int j = 0; j < us.length(); j++) {
                    JSONArray x = us.getJSONArray(j);
                    Unit u = new Unit();
                    u.t = x.optString(0, "");
                    u.p = x.optInt(1, 0);
                    u.e = x.optString(2, "");
                    k.u.add(u);
                }
                if (!k.u.isEmpty()) list.add(k);
            }
        } catch (JSONException e) {
            emit(ev("err").put2("msg", "읽을 목록을 해석하지 못했습니다."));
            stopAll(false);
            return;
        }
        if (list.isEmpty()) {
            emit(ev("end"));
            stopAll(false);
            return;
        }
        cancelSingle();
        cards = list;
        if (!takeFocus()) {
            emit(ev("err").put2("msg", "다른 앱이 소리를 쓰고 있어 시작하지 못했습니다."));
            stopAll(false);
            return;
        }
        startAt(0, 0);
    }

    private void startAt(int ci, int ui) {
        if (cards == null || ci < 0 || ci >= cards.size()) return;
        gen++;
        tts.stop();
        playing = true;
        paused = false;
        cur = ci;
        curUnit = ui;
        enqueuedTo = -1;
        finalId = null;
        lastStartKey = -1;
        if (ui == 0) curEv = "";
        acquire();
        enqueueCard(ci, ui);
        if (!curEv.isEmpty() && ui > 0) emitPhase(ci, curEv); // 이어서 읽을 때 화면 표시를 되살린다
        updateSession();
    }

    private void enqueueCard(int ci, int fromUnit) {
        Card c = cards.get(ci);
        tts.setSpeechRate(rate);
        boolean lastCard = ci == cards.size() - 1;
        String lastId = null;
        for (int ui = fromUnit; ui < c.u.size(); ui++) {
            Unit u = c.u.get(ui);
            boolean lastUnit = lastCard && ui == c.u.size() - 1;
            String base = "g" + gen + ":" + ci + ":" + ui;
            if (!u.t.isEmpty()) {
                tts.speak(say(u.t), TextToSpeech.QUEUE_ADD, new Bundle(), base + ":t");
                lastId = base + ":t";
            }
            int p = lastUnit ? 0 : u.p;
            if (p > 0) {
                tts.playSilentUtterance(p, TextToSpeech.QUEUE_ADD, base + ":s");
                lastId = base + ":s";
            }
        }
        enqueuedTo = ci;
        if (lastCard) {
            if (lastId == null) { // 읽을 것이 없는 마지막 카드
                lastId = "g" + gen + ":" + ci + ":0:s";
                tts.playSilentUtterance(1, TextToSpeech.QUEUE_ADD, lastId);
            }
            finalId = lastId;
        }
    }

    private void uttStart(String id) {
        if (id.startsWith(TAG_SINGLE_PREFIX)) {
            singleStart(id);
            return;
        }
        int[] g = parse(id);
        if (g == null || g[0] != gen || cards == null) return;
        int ci = g[1], ui = g[2];
        int key = ci * 100000 + ui;
        if (key == lastStartKey) return;
        lastStartKey = key;
        boolean newCard = ci != cur;
        cur = ci;
        curUnit = ui;
        Unit u = cards.get(ci).u.get(ui);
        if (newCard) curEv = "";
        if (!u.e.isEmpty()) {
            curEv = u.e;
            snap();
            emitPhase(ci, u.e);
        }
        if (newCard || ui == 0) updateSession();
        // 다음 카드를 미리 줄 세워 끊김 없이 넘어가게 한다
        if (enqueuedTo == ci && ci + 1 < cards.size()) enqueueCard(ci + 1, 0);
    }

    private void uttDone(String id) {
        if (id.startsWith(TAG_SINGLE_PREFIX)) {
            singleDone(id);
            return;
        }
        int[] g = parse(id);
        if (g == null || g[0] != gen) return;
        if (id.equals(finalId)) {
            emit(ev("end"));
            stopAll(false);
        }
    }

    private static int[] parse(String id) {
        try {
            String[] s = id.split(":");
            return new int[]{Integer.parseInt(s[0].substring(1)), Integer.parseInt(s[1]), Integer.parseInt(s[2])};
        } catch (RuntimeException e) {
            return null;
        }
    }

    void pause() {
        if (!playing || cards == null) return;
        gen++;
        tts.stop();
        playing = false;
        paused = true;
        release();
        emit(ev("pause"));
        updateSession();
    }

    void resume() {
        if (!paused || cards == null) return;
        if (!takeFocus()) return;
        startAt(cur, curUnit);
        emit(ev("resume"));
    }

    void next() {
        if (cards == null) return;
        if (cur + 1 >= cards.size()) {
            emit(ev("end"));
            stopAll(false);
            return;
        }
        if (!hasFocus && !takeFocus()) return;
        startAt(cur + 1, 0);
    }

    void prev() {
        if (cards == null) return;
        if (!hasFocus && !takeFocus()) return;
        startAt(Math.max(0, curUnit > 1 ? cur : cur - 1), 0);
    }

    void toggle() {
        if (playing) pause();
        else resume();
    }

    void setRate(float r) {
        rate = r;
        if (playing && cards != null) startAt(cur, curUnit);
    }

    /** 모두 멈춘다. close 이면 서비스도 끝낸다. */
    void stopAll(boolean close) {
        boolean was = playing || paused || cards != null;
        gen++;
        if (tts != null) tts.stop();
        playing = false;
        paused = false;
        cards = null;
        cur = -1;
        curEv = "";
        page = "";
        cancelSingle();
        release();
        dropFocus();
        session.setActive(false);
        if (foreground) {
            stopForeground(STOP_FOREGROUND_REMOVE);
            foreground = false;
        }
        snap();
        if (was) emit(ev("stop"));
        if (close) stopSelf();
        else main.postDelayed(this::stopIfIdle, 60_000);
    }

    // ───────────── 한 문장 읽기(🔊 버튼) ─────────────

    void speakSingle(String id, String text, float r) {
        if (playing || paused) stopAll(false);
        cancelSingle();
        gen++;
        tts.stop();
        if (!takeFocus()) {
            Listener l = listener;
            if (l != null) l.onSingleEvent(id, "end");
            return;
        }
        singleId = id;
        tts.setSpeechRate(r);
        String[] parts = (text == null ? "" : text).split(BREAK, -1);
        String last = null;
        int n = 0;
        for (int k = 0; k < parts.length; k++) {
            String t = parts[k].trim();
            String base = TAG_SINGLE_PREFIX + gen + ":" + id + ":" + (n++);
            if (!t.isEmpty()) {
                tts.speak(say(t), TextToSpeech.QUEUE_ADD, new Bundle(), base);
                last = base;
            }
            if (k < parts.length - 1) {
                String s = TAG_SINGLE_PREFIX + gen + ":" + id + ":" + (n++);
                tts.playSilentUtterance(300, TextToSpeech.QUEUE_ADD, s);
                last = s;
            }
        }
        if (last == null) {
            last = TAG_SINGLE_PREFIX + gen + ":" + id + ":0";
            tts.playSilentUtterance(1, TextToSpeech.QUEUE_ADD, last);
        }
        singleLastUtt = last;
    }

    private boolean singleStarted;

    private void singleStart(String utt) {
        if (singleId == null || !utt.startsWith(TAG_SINGLE_PREFIX + gen + ":")) return;
        if (singleStarted) return;
        singleStarted = true;
        Listener l = listener;
        if (l != null) l.onSingleEvent(singleId, "start");
    }

    private void singleDone(String utt) {
        if (singleId == null || !utt.equals(singleLastUtt)) return;
        String id = singleId;
        singleId = null;
        singleStarted = false;
        dropFocus();
        Listener l = listener;
        if (l != null) l.onSingleEvent(id, "end");
    }

    private void cancelSingle() {
        if (singleId == null) return;
        String id = singleId;
        singleId = null;
        singleStarted = false;
        Listener l = listener;
        if (l != null) l.onSingleEvent(id, "end");
    }

    // ───────────── 화면에 알리기 ─────────────

    private static final class Ev extends JSONObject {
        Ev put2(String k, Object v) {
            try {
                put(k, v);
            } catch (JSONException ignored) {
            }
            return this;
        }
    }

    private Ev ev(String type) {
        return new Ev().put2("t", type).put2("page", page).put2("run", run);
    }

    private void emitPhase(int ci, String e) {
        Card c = cards.get(ci);
        if (!markKey.isEmpty() && e.startsWith("q0"))
            getSharedPreferences(MARKS, MODE_PRIVATE).edit().putString(markKey, c.id).apply();
        emit(ev("phase").put2("i", ci).put2("id", c.id).put2("pos", c.pos).put2("np", c.np).put2("e", e));
    }

    private void emit(JSONObject o) {
        Listener l = listener;
        if (l != null) l.onReaderEvent(o.toString());
    }

    private static final String MARKS = "marks";

    static String mark(Context ctx, String key) {
        if (key == null || key.isEmpty()) return "";
        return ctx.getSharedPreferences(MARKS, MODE_PRIVATE).getString(key, "");
    }

    /** 화면이 다시 열렸을 때 맞춰 그릴 현재 상태(웹 화면 스레드에서 읽으므로 사본을 돌려준다). */
    static String stateJson() {
        return stateSnap;
    }

    private void snap() {
        JSONObject o = new JSONObject();
        try {
            if (cards == null || cur < 0 || cur >= cards.size()) {
                o.put("active", false);
            } else {
                Card c = cards.get(cur);
                o.put("active", true).put("paused", paused).put("page", page).put("run", run)
                        .put("i", cur).put("id", c.id).put("pos", c.pos).put("np", c.np).put("e", curEv)
                        .put("rate", rate);
            }
        } catch (JSONException ignored) {
        }
        stateSnap = o.toString();
    }

    static String activePage() {
        ReaderService s = instance;
        return s != null && s.cards != null && !s.page.isEmpty() ? s.page : null;
    }

    // ───────────── 소리 초점·잠금·알림 ─────────────

    private boolean takeFocus() {
        if (hasFocus) return true;
        int r = audio.requestAudioFocus(focusReq);
        hasFocus = r == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        return hasFocus;
    }

    private void dropFocus() {
        if (hasFocus) audio.abandonAudioFocusRequest(focusReq);
        hasFocus = false;
        resumeOnGain = false;
    }

    @Override
    public void onAudioFocusChange(int change) {
        switch (change) {
            case AudioManager.AUDIOFOCUS_LOSS:
                hasFocus = false;
                resumeOnGain = false;
                pause();
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT:
                if (playing) {
                    pause();
                    resumeOnGain = true;
                }
                break;
            case AudioManager.AUDIOFOCUS_GAIN:
                hasFocus = true;
                if (resumeOnGain) {
                    resumeOnGain = false;
                    resume();
                }
                break;
            default:
                break;
        }
    }

    private final BroadcastReceiver noisy = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(i.getAction())) pause(); // 이어폰이 빠지면 잠시 멈춤
        }
    };

    private void acquire() {
        wake.acquire(4L * 60 * 60 * 1000);
        startKeepAlive();
        if (!noisyRegistered) {
            IntentFilter f = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
            if (Build.VERSION.SDK_INT >= 33) registerReceiver(noisy, f, Context.RECEIVER_NOT_EXPORTED);
            else registerReceiver(noisy, f);
            noisyRegistered = true;
        }
    }

    private void release() {
        if (wake.isHeld()) wake.release();
        stopKeepAlive();
        if (noisyRegistered) {
            try {
                unregisterReceiver(noisy);
            } catch (IllegalArgumentException ignored) {
            }
            noisyRegistered = false;
        }
    }

    /**
     * 읽는 동안 소리 없는 오디오를 함께 틀어 둔다. 음성은 음성 엔진 앱이 내므로,
     * 이렇게 해야 이 앱이 '재생 중'으로 인정되어 이어폰 버튼이 이 앱으로 오고 절전 중에도 끊기지 않는다.
     */
    private void startKeepAlive() {
        try {
            if (keepAlive == null) {
                int sr = 8000;
                short[] zeros = new short[sr];
                keepAlive = new AudioTrack.Builder()
                        .setAudioAttributes(attrs)
                        .setAudioFormat(new AudioFormat.Builder()
                                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                                .setSampleRate(sr)
                                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                                .build())
                        .setTransferMode(AudioTrack.MODE_STATIC)
                        .setBufferSizeInBytes(zeros.length * 2)
                        .build();
                keepAlive.write(zeros, 0, zeros.length);
                keepAlive.setLoopPoints(0, zeros.length, -1);
            }
            if (keepAlive.getPlayState() != AudioTrack.PLAYSTATE_PLAYING) keepAlive.play();
        } catch (RuntimeException e) {
            keepAlive = null; // 없어도 읽기는 된다
        }
    }

    private void stopKeepAlive() {
        if (keepAlive == null) return;
        try {
            keepAlive.pause();
        } catch (RuntimeException ignored) {
        }
    }

    private void createChannel() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        NotificationChannel ch = new NotificationChannel(CHANNEL, "카드 읽기", NotificationManager.IMPORTANCE_LOW);
        ch.setDescription("읽는 중인 카드와 멈춤·다음 버튼");
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);
    }

    private PendingIntent svc(String action, int req) {
        Intent i = new Intent(this, ReaderService.class).setAction(action);
        return PendingIntent.getService(this, req, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private Notification buildNotification() {
        String name = "카드 읽기", text = title;
        if (cards != null && cur >= 0 && cur < cards.size()) {
            Card c = cards.get(cur);
            name = c.name.isEmpty() ? "카드" : c.name;
            text = title + " · " + c.pos + (paused ? " · 일시정지" : "");
        } else if (cards != null) {
            text = title + " · 준비 중";
        }
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(name)
                .setContentText(text)
                .setContentIntent(pi)
                .setOngoing(playing)
                .setShowWhen(false)
                .setOnlyAlertOnce(true)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_TRANSPORT)
                .addAction(new Notification.Action.Builder(
                        android.graphics.drawable.Icon.createWithResource(this, R.drawable.ic_prev), "이전 카드",
                        svc(ACT_PREV, 11)).build())
                .addAction(new Notification.Action.Builder(
                        android.graphics.drawable.Icon.createWithResource(this,
                                playing ? R.drawable.ic_pause : R.drawable.ic_play),
                        playing ? "일시정지" : "재생", svc(ACT_TOGGLE, 12)).build())
                .addAction(new Notification.Action.Builder(
                        android.graphics.drawable.Icon.createWithResource(this, R.drawable.ic_next), "다음 카드",
                        svc(ACT_NEXT, 13)).build())
                .addAction(new Notification.Action.Builder(
                        android.graphics.drawable.Icon.createWithResource(this, R.drawable.ic_close), "끝내기",
                        svc(ACT_CLOSE, 14)).build())
                .setStyle(new Notification.MediaStyle()
                        .setMediaSession(session.getSessionToken())
                        .setShowActionsInCompactView(0, 1, 2));
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return b.build();
    }

    private void goForeground() {
        Notification n = buildNotification();
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTI_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(NOTI_ID, n);
        }
        foreground = true;
    }

    private void updateSession() {
        snap();
        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_STOP;
        session.setPlaybackState(new PlaybackState.Builder()
                .setActions(actions)
                .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                        PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f)
                .build());
        if (cards != null && cur >= 0 && cur < cards.size()) {
            Card c = cards.get(cur);
            session.setMetadata(new MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, c.name)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, title)
                    .putString(MediaMetadata.METADATA_KEY_ALBUM, c.pos)
                    .build());
        }
        session.setActive(true);
        if (cards != null) {
            if (foreground) {
                getSystemService(NotificationManager.class).notify(NOTI_ID, buildNotification());
            } else {
                goForeground();
            }
        }
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // 최근 앱 목록에서 앱을 밀어 없애도, 읽는 중이면 계속 읽는다(알림의 끝내기로 멈춤).
        if (!playing && !paused) stopSelf();
    }

    @Override
    public void onDestroy() {
        instance = null;
        gen++;
        release();
        dropFocus();
        if (keepAlive != null) {
            try {
                keepAlive.release();
            } catch (RuntimeException ignored) {
            }
            keepAlive = null;
        }
        if (tts != null) {
            tts.stop();
            tts.shutdown();
            tts = null;
        }
        session.release();
        main.removeCallbacksAndMessages(null);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    /** 편미분 기호는 「라운드」로 읽는다: 기호 ∂ 와, 카드 파일 읽기 글에 이미 적힌 「파셜」 모두 */
    static String say(String t) {
        if (t == null || (t.indexOf('\u2202') < 0 && t.indexOf("파셜") < 0)) return t;
        return t.replaceAll("\\s*\u2202\\s*", " 라운드 ").replace("파셜", "라운드").replaceAll(" {2,}", " ").trim();
    }

}
