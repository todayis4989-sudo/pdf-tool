package io.pdfdogu.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.IBinder;
import android.os.PowerManager;

/**
 * 글자 인식 중에만 켜 두는 '앞쪽 서비스'(알림이 떠 있는 동안 안드로이드가 앱을 멈추거나 닫지 않음)와
 * CPU 깨우기(화면이 꺼져도 계산이 멈추지 않게). 인식이 끝나면 바로 끈다.
 */
public class WorkService extends Service {
    private static final String CH = "work";
    private static final int ID = 1;
    private static volatile boolean running;
    private PowerManager.WakeLock lock;

    static Notification build(Context c, String title, String text) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(CH) == null)
            nm.createNotificationChannel(new NotificationChannel(CH, "글자 인식 진행", NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(c, 0,
                new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Builder(c, CH)
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle("PDF 도구 · " + (title == null || title.isEmpty() ? "글자 인식 중" : title))
                .setContentText(text == null ? "" : text)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(open)
                .build();
    }

    /** 처음이면 서비스를 켜고, 켜져 있으면 알림 글만 바꾼다(백그라운드에서 서비스를 새로 켜는 것은 안드로이드가 막으므로) */
    static void update(Context c, String title, String text) {
        if (running) {
            c.getSystemService(NotificationManager.class).notify(ID, build(c, title, text));
        } else {
            running = true;
            c.startForegroundService(new Intent(c, WorkService.class).putExtra("title", title).putExtra("text", text));
        }
    }

    static void stop(Context c) {
        if (!running) return;
        running = false;
        c.stopService(new Intent(c, WorkService.class));
    }

    @Override
    public int onStartCommand(Intent i, int flags, int startId) {
        Notification n = build(this, i == null ? null : i.getStringExtra("title"), i == null ? null : i.getStringExtra("text"));
        if (android.os.Build.VERSION.SDK_INT >= 34) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(ID, n);
        if (lock == null) {
            lock = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "pdfdogu:ocr");
            lock.acquire(12 * 60 * 60 * 1000L); // 아무리 길어도 12시간 뒤에는 저절로 풀림
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        if (lock != null && lock.isHeld()) lock.release();
        lock = null;
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent i) { return null; }
}
