package com.firecards.book;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * 교재 화면의 음성 읽기를 맡는 서비스. 화면이 꺼져도 앱이 살아 있게 앞쪽(포그라운드) 서비스로 돈다.
 * 화면 스크립트가 쌓은 문장을 차례로 읽고, 문장마다 시작·끝을 알린다. 조용해지고 1분이 지나면 스스로 끝난다.
 */
public final class SpeakService extends Service implements TextToSpeech.OnInitListener {
    static final String ACT_START = "start", ACT_STOP = "stop";
    private static final String CHANNEL = "speak";
    private static final int NOTI_ID = 7;
    private static final long IDLE_MS = 60_000;

    interface Listener {
        void onSpeech(String id, String type);
        void onStopped();
    }

    private static SpeakService self;
    static Listener listener;
    /** 서비스가 뜨기 전에 들어온 명령(UI 스레드에서만 다룬다) */
    static final List<Runnable> waiting = new ArrayList<>();

    private final Handler main = new Handler(Looper.getMainLooper());
    private TextToSpeech tts;
    private boolean ready;
    private final List<Runnable> untilReady = new ArrayList<>();
    private AudioManager audio;
    private AudioFocusRequest focus;
    private boolean hasFocus;
    private final Runnable idleStop = this::stopSelf;

    static SpeakService get() {
        return self;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        self = this;
        audio = (AudioManager) getSystemService(AUDIO_SERVICE);
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                .setOnAudioFocusChangeListener(c -> {
                    if (c == AudioManager.AUDIOFOCUS_LOSS || c == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                        hasFocus = false;
                        halt(); // 전화·다른 소리가 오면 멈춘다
                    }
                }).build();
        tts = new TextToSpeech(this, this);
        startFg();
    }

    @Override
    public void onInit(int status) {
        main.post(() -> {
            if (status == TextToSpeech.SUCCESS) {
                tts.setLanguage(Locale.KOREAN);
                tts.setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build());
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override public void onStart(String id) { tell(id, "start"); }
                    @Override public void onDone(String id) { tell(id, "end"); main.post(SpeakService.this::checkIdle); }
                    @Override public void onError(String id) { tell(id, "error"); main.post(SpeakService.this::checkIdle); }
                    @Override public void onError(String id, int code) { onError(id); }
                });
            }
            ready = true;
            for (Runnable r : untilReady) r.run();
            untilReady.clear();
        });
    }

    private void tell(String id, String type) {
        // 쉼으로 나눈 조각: 첫 조각의 시작만 원래 id로 알리고 나머지 조각 알림은 버린다(끝은 마지막 조각이 원래 id로 알림)
        if (id != null && id.startsWith("~")) {
            if (id.startsWith("~s|") && "start".equals(type)) id = id.substring(3);
            else return;
        }
        final String fid = id;
        main.post(() -> {
            Listener l = listener;
            if (l != null) l.onSpeech(fid, type);
        });
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        startFg();
        if (intent != null && ACT_STOP.equals(intent.getAction())) {
            halt();
            return START_NOT_STICKY;
        }
        for (Runnable r : waiting) r.run();
        waiting.clear();
        return START_NOT_STICKY;
    }

    void speak(String id, String text, float rate, float pitch) {
        main.removeCallbacks(idleStop);
        if (!ready) {
            untilReady.add(() -> speak(id, text, rate, pitch));
            return;
        }
        if (!hasFocus) hasFocus = audio.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        tts.setSpeechRate(Math.max(0.3f, Math.min(3f, rate)));
        tts.setPitch(Math.max(0.5f, Math.min(2f, pitch)));
        String t = text == null ? "" : text.trim();
        if (t.isEmpty()) { tts.playSilentUtterance(1, TextToSpeech.QUEUE_ADD, id); return; }
        // 화면이 넣은 쉼 표시 \u0001300\u0001 (SSML <break time="300ms"/> 를 tts.js 가 바꾼 것): 그 자리에 진짜 쉼을 넣는다
        String[] parts = t.split("\u0001");
        if (parts.length < 3) { tts.speak(t.replace("\u0001", " "), TextToSpeech.QUEUE_ADD, new Bundle(), id); return; }
        int last = parts.length - 1;
        while (last > 0 && parts[last].trim().isEmpty()) last--;
        boolean first = true;
        for (int i = 0; i <= last; i++) {
            String seg = parts[i].trim();
            if (i % 2 == 1) {
                long ms; try { ms = Math.min(3000, Long.parseLong(seg)); } catch (NumberFormatException e) { ms = 300; }
                if (i < last) tts.playSilentUtterance(ms, TextToSpeech.QUEUE_ADD, "~|" + id + "#" + i);
                continue;
            }
            if (seg.isEmpty() && i < last) continue;
            String uid = i == last ? id : (first ? "~s|" : "~|") + id + "#" + i;
            tts.speak(seg, TextToSpeech.QUEUE_ADD, new Bundle(), uid);
            first = false;
        }
    }

    /** 화면이 멈춤을 눌렀을 때: 쌓인 문장만 버린다(화면은 이미 알고 있음) */
    void stop() {
        untilReady.clear();
        if (ready) tts.stop();
        checkIdle();
    }

    /** 앱 쪽 사정(알림의 멈춤·전화)으로 끊을 때: 화면에도 알린다 */
    private void halt() {
        stop();
        Listener l = listener;
        if (l != null) l.onStopped();
    }

    private void checkIdle() {
        if (ready && tts.isSpeaking()) return;
        if (hasFocus) {
            audio.abandonAudioFocusRequest(focus);
            hasFocus = false;
        }
        main.removeCallbacks(idleStop);
        main.postDelayed(idleStop, IDLE_MS);
    }

    private void startFg() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "교재 읽기", NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        PendingIntent open = PendingIntent.getActivity(this, 0,
                new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent stop = PendingIntent.getService(this, 1,
                new Intent(this, SpeakService.class).setAction(ACT_STOP),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle("소방 웹교재")
                .setContentText("교재 읽기")
                .setContentIntent(open)
                .setOngoing(true)
                .addAction(new Notification.Action.Builder(null, "멈춤", stop).build())
                .build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTI_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        else startForeground(NOTI_ID, n);
    }

    @Override
    public void onDestroy() {
        main.removeCallbacksAndMessages(null);
        if (hasFocus) audio.abandonAudioFocusRequest(focus);
        if (tts != null) tts.shutdown();
        self = null;
        Listener l = listener;
        if (l != null) l.onStopped();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
