package ir.raha.aibridge;

import static ir.raha.aibridge.Net.obj;

import android.app.*;
import android.content.Intent;
import android.os.IBinder;
import org.json.*;

public final class Relay extends Service {
  private final Net net = new Net();
  private final JSONArray history = new JSONArray();
  private Raha a;
  private Thread worker;
  private boolean temporary = false;
  private int count;
  private static final String CHANNEL = "bridge";

  public IBinder onBind(Intent i) {
    return null;
  }

  public int onStartCommand(Intent i, int flags, int startId) {
    a = (Raha) getApplication();
    if (i == null || "stop".equals(i.getAction())) {
      stopSelf();
      return START_NOT_STICKY;
    }
    if (worker != null) return START_NOT_STICKY;
    NotificationManager manager = getSystemService(NotificationManager.class);
    manager.createNotificationChannel(
        new NotificationChannel(CHANNEL, "دریافت پیام‌ها", NotificationManager.IMPORTANCE_LOW));
    PendingIntent open =
        PendingIntent.getActivity(
            this, 3, new Intent(this, Main.class), PendingIntent.FLAG_IMMUTABLE);
    PendingIntent stop =
        PendingIntent.getService(
            this, 4, new Intent(this, Relay.class).setAction("stop"), PendingIntent.FLAG_IMMUTABLE);
    startForeground(
        81,
        new Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.mark)
            .setContentTitle("پل تلگرام رها")
            .setContentText("دریافت پیام شخصی روشن است")
            .setOngoing(true)
            .setContentIntent(open)
            .addAction(new Notification.Action.Builder(null, "توقف", stop).build())
            .build());
    a.running = true;
    a.note(a.owner == 0 ? "ربات را باز کن و تا پنج دقیقه Start بزن." : "در حال اتصال به تلگرام…");
    worker = new Thread(() -> runLoop(), "RahaPoll");
    worker.start();
    return START_NOT_STICKY;
  }

  static long retryDelay(int n){
    return Math.min(60000L,1500L << Math.min(6,Math.max(0,n-1)));
  }
  private void runLoop() {
    try {
      String token = a.get("token");
      long started = Plan.now();
      long offset = Long.parseLong("0" + a.get("offset"));
      int retries = 0;
      while (!net.stopped) {
        JSONArray updates;
        try {
          updates =
              (JSONArray)
                  net.tg(
                      token,
                      "getUpdates",
                      obj(
                          "offset",
                          offset,
                          "limit",
                          10,
                          "timeout",
                          18,
                          "allowed_updates",
                          new JSONArray().put("message")));
          retries = 0;
          if (a.owner == 0 && a.until < Plan.now()) {
            a.note("مهلت پیوند پایان یافت. دوباره شروع کن.");
            break;
          }
          if (a.owner != 0 && a.question.isEmpty())
            a.note(
                a.manual
                    ? "در انتظار پرسش • حالت دستی"
                    : "در حال دریافت پیام  •  " + count + " پاسخ در این نوبت");
        } catch (java.io.IOException ex) {
          if (net.stopped) return;
          if(net.stopped) return;
          retries=Math.min(8,retries+1);
          a.note("اتصال قطع شد. تلاش دوباره…");
          Thread.sleep(retryDelay(retries));
          continue;
        }
        for (int i = 0; i < updates.length() && !net.stopped; i++) {
          JSONObject u = updates.getJSONObject(i);
          long update = u.getLong("update_id");
          if (update < offset) continue;
          offset = update + 1;
          a.save("offset", "" + offset);
          JSONObject m = u.optJSONObject("message");
          if (m == null) continue;
          long id = privateHuman(m);
          if (id == 0) continue;
          String text = m.optString("text", "").trim();
          if (a.owner == 0) {
            if (a.candidate == 0
                && a.until >= Plan.now()
                && !a.pair.isEmpty()
                && text.equals("/start " + a.pair)) {
              a.pair = "";
              a.candidate = id;
              a.note("شناسهٔ دریافتی را روی گوشی تأیید کن.");
            }
            continue;
          }
          if (id != a.owner) continue;
          // Never transmit a backlog to a newly selected account.
          if (m.optLong("date") < started - 5) {
            a.note("پیام پیش از شروع سرویس به مدل نرفت. دوباره بفرست.");
            continue;
          }
          boolean file=m.has("document")||m.has("photo");
          String result;
          if (text.equals("/ping")) result = "pong";
          else if (text.equals("/start") || text.equals("/help"))
            result =
                "رها • گفتگوی خصوصی متنی\n"
                    + "/ping آزمایش تلگرام\n"
                    + "/status وضعیت\n"
                    + "/new پاک کردن گفتگو\n"
                    + "/temp تغییر حالت موقت";
          else if (text.equals("/status"))
            result =
                (a.manual ? "Grok • انتقال دستی" : a.model)
                    + "\nپاسخ‌ها "
                    + count
                    + (temporary ? " • موقت" : "");
          else if (text.equals("/new")) {
            clearHistory();
            a.question = "";
            a.refresh();
            result = "گفتگو پاک شد.";
          } else if (text.equals("/temp")) {
            temporary = !temporary;
            clearHistory();
            result = temporary ? "بدون سابقه" : "حافظهٔ این نوبت فعال شد.";
          } else if(file){
            if (a.manual||!"yes".equals(a.get("files")))result="پیوست ارسال نشد. در تنظیمات حساب ChatGPT، ارسال فایل را فعال کن.";
            else if(m.has("media_group_id"))result="برای پیشگیری از چند درخواست، فقط یک فایل در هر پیام بفرست.";
            else try{
              Object content=net.file(token,m);
              result=new Plan(a,net).askContent(a.model,content,history);
              count++;
            }catch(Exception e){result=Raha.message(e);}
          } else if (text.isEmpty() || text.startsWith("/")) result = "پیام متنی یا /help بفرست.";
          else if (a.manual) {
            if (a.question.isEmpty()) {
              a.question = text;
              a.note("پرسش تازه در بخش انتقال دستی آماده است.");
              result = "متن در رها آماده است. انتقال به گراک و برگرداندن پاسخ دستی است.";
            } else result = "یک پرسش در انتظار پاسخ است. برای کنار گذاشتن آن /new بفرست.";
          } else {
            a.note("در حال دریافت پاسخ از ChatGPT…");
            try {
              result = new Plan(a, net).ask(a.model, text, history);
              if (!temporary) {
                history.put(obj("role", "user", "content", text));
                history.put(
                    obj(
                        "role",
                        "assistant",
                        "content",
                        result.substring(0, Math.min(result.length(), 4000))));
                while (history.length() > 8) history.remove(0);
              }
              count++;
            } catch (Exception ex) {
              result = Raha.message(ex);
            }
          }
          if (!net.stopped) try{net.tell(token,id,result);}
          catch(java.io.IOException e){
            a.note("تحویل پاسخ تأیید نشد. برای جلوگیری از تکرار، خودکار ارسال نمی‌شود.");
          }
        }
      }
    } catch (Exception e) {
      if (!net.stopped) a.note(Raha.message(e));
    } finally {
      if (!net.stopped) stopSelf();
    }
  }

  static long privateHuman(JSONObject m) throws Exception {
    JSONObject f = m.optJSONObject("from"), c = m.optJSONObject("chat");
    if (f == null || c == null || f.optBoolean("is_bot") || !"private".equals(c.optString("type")))
      return 0;
    long id = f.optLong("id");
    return id > 0 && id == c.optLong("id") ? id : 0;
  }

  private void clearHistory() {
    while (history.length() > 0) history.remove(0);
  }

  public void onTimeout(int startId, int fgsType) {
    a.note("مهلت سرویس اندروید پایان یافت.");
    stopSelf();
  }

  public void onDestroy() {
    net.stopped=true;
    if (a != null) {
      a.running = false;
      a.candidate = 0;
      a.pair = "";
      a.question = "";
      a.refresh();
    }
    net.stopped = true;
    if (worker != null) worker.interrupt();
    new Thread(net::cancel).start();
    stopForeground(STOP_FOREGROUND_REMOVE);
    super.onDestroy();
  }
}
