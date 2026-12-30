package ir.raha.aibridge;

import static ir.raha.aibridge.Net.obj;
import static ir.raha.aibridge.Raha.Info;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.*;
import android.net.Uri;
import android.os.*;
import android.text.*;
import android.view.*;
import android.view.inputmethod.*;
import android.widget.*;
import java.util.*;
import org.json.*;

public final class Main extends Activity {
  Raha a;
  Typeface fa;
  LinearLayout holder, page;
  ScrollView scroll;
  TextView state, details;
  EditText token, answer;
  Spinner models;
  Button[] tabs = new Button[3];
  int active = 0;
  boolean dark;
  String bg, fg, muted, paper, accent, stroke, soft, last = "";
  Net task;
  Runnable refresh;

  int dp(int v) {
    return Math.round(getResources().getDisplayMetrics().density * v);
  }

  int col(String c) {
    return Color.parseColor("#" + c);
  }

  GradientDrawable box(String fill, int radius, String border) {
    GradientDrawable d = new GradientDrawable();
    d.setColor(col(fill));
    d.setCornerRadius(dp(radius));
    if (border != null) d.setStroke(dp(1), col(border));
    return d;
  }

  void add(LinearLayout p, View v, int top) {
    LinearLayout.LayoutParams l = new LinearLayout.LayoutParams(-1, -2);
    l.topMargin = dp(top);
    p.addView(v, l);
  }

  LinearLayout stack(int direction) {
    LinearLayout l = new LinearLayout(this);
    l.setOrientation(direction);
    return l;
  }

  TextView text(LinearLayout parent, String value, int size, String color, boolean bold, int top) {
    TextView v = new TextView(this);
    v.setText(value);
    v.setTextSize(size);
    v.setTextColor(col(color));
    v.setTypeface(fa, bold ? Typeface.BOLD : Typeface.NORMAL);
    v.setTextDirection(View.TEXT_DIRECTION_FIRST_STRONG_RTL);
    v.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
    v.setLineSpacing(dp(2), 1.05f);
    add(parent, v, top);
    return v;
  }

  Button button(LinearLayout p, String t, boolean primary, Runnable onTap) {
    Button b = new Button(this);
    b.setAllCaps(false);
    b.setText(t);
    b.setTextSize(14);
    b.setTypeface(fa, Typeface.BOLD);
    b.setTextColor(col(primary ? "FFFFFF" : accent));
    b.setMinHeight(dp(48));
    b.setMinimumWidth(0);
    b.setPadding(dp(8), dp(9), dp(8), dp(9));
    b.setStateListAnimator(null);
    b.setBackground(box(primary ? "007765" : soft, 14, null));
    b.setOnClickListener(v -> onTap.run());
    if (p != null) add(p, b, 10);
    return b;
  }

  EditText field(LinearLayout p, String hint, boolean secret) {
    EditText v = new EditText(this);
    v.setTextSize(15);
    v.setTextColor(col(fg));
    v.setHintTextColor(col(muted));
    v.setTypeface(fa);
    v.setBackground(box(bg, 12, stroke));
    v.setPadding(dp(12), dp(13), dp(12), dp(13));
    v.setHint(hint);
    v.setSaveEnabled(false);
    v.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
    if (secret) {
      v.setSingleLine(true);
      v.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
      v.setTextDirection(View.TEXT_DIRECTION_LTR);
    } else {
      v.setMinLines(3);
      v.setMaxLines(8);
    }
    add(p, v, 10);
    return v;
  }

  LinearLayout card(String label, String hint) {
    LinearLayout p = stack(LinearLayout.VERTICAL);
    p.setBackground(box(paper, 21, stroke));
    p.setPadding(dp(16), dp(14), dp(16), dp(16));
    add(page, p, 14);
    text(p, label, 18, fg, true, 0);
    if (!hint.isEmpty()) text(p, hint, 14, muted, false, 4);
    return p;
  }

  void toast(String s) {
    Toast.makeText(this, s, Toast.LENGTH_LONG).show();
  }

  void open(String url) {
    try {
      startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
    } catch (Exception e) {
      toast("مرورگر یا برنامهٔ مناسب نصب نیست.");
    }
  }

  public void onCreate(Bundle s) {
    super.onCreate(s);
    a = (Raha) getApplication();
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    fa = Typeface.createFromAsset(getAssets(), "fa.ttf");
    dark = (getResources().getConfiguration().uiMode & 48) == 32;
    bg = dark ? "0D2025" : "F2F6F5";
    fg = dark ? "ECFAF7" : "122E36";
    muted = dark ? "B0C7C9" : "496169";
    paper = dark ? "172E34" : "FFFFFF";
    accent = dark ? "77E4BF" : "006455";
    soft = dark ? "244740" : "E4F5EE";
    stroke = dark ? "30464C" : "DCE6E4";
    LinearLayout root = stack(LinearLayout.VERTICAL);
    root.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
    root.setBackgroundColor(col(bg));
    root.setFitsSystemWindows(true);
    setContentView(root);
    getWindow().setStatusBarColor(col(bg));
    if (dark) getWindow().getDecorView().setSystemUiVisibility(0);
    holder = stack(LinearLayout.VERTICAL);
    holder.setPadding(dp(16), dp(13), dp(16), 0);
    add(root, holder, 0);
    LinearLayout bar = stack(LinearLayout.HORIZONTAL);
    bar.setGravity(Gravity.CENTER_VERTICAL);
    add(holder, bar, 0);
    ImageView mark = new ImageView(this);
    mark.setImageResource(R.drawable.mark);
    bar.addView(mark, dp(40), dp(40));
    TextView title = text(bar, "  رها", 24, fg, true, 0);
    title.setLayoutParams(new LinearLayout.LayoutParams(0, -2, 1));
    TextView ver = text(bar, "۱.۲.۰", 12, accent, true, 0);
    ver.setLayoutParams(new LinearLayout.LayoutParams(-2, -2));
    state = text(holder, "", 14, fg, true, 10);
    state.setBackground(box(soft, 13, null));
    state.setPadding(dp(11), dp(9), dp(11), dp(9));
    details = text(holder, "", 13, muted, false, 5);
    LinearLayout nav = stack(LinearLayout.HORIZONTAL);
    add(holder, nav, 9);
    String[] labels = {"مدل", "تلگرام", "اجرا"};
    for (int i = 0; i < 3; i++) {
      final int q = i;
      tabs[i] = button(null, labels[i], false, () -> show(q));
      LinearLayout.LayoutParams l = new LinearLayout.LayoutParams(0, -2, 1);
      l.leftMargin = dp(2);
      l.rightMargin = dp(2);
      nav.addView(tabs[i], l);
    }
    scroll = new ScrollView(this);
    root.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
    page = stack(LinearLayout.VERTICAL);
    page.setPadding(dp(16), 0, dp(16), dp(24));
    scroll.addView(page);
    refresh =
        () ->
            runOnUiThread(
                () -> {
                  if (isDestroyed()) return;
                  status();
                  if (!last.equals(tag())) show(active);
                });
    a.changed = refresh;
    show(a.running ? 2 : 0);
  }

  String tag() {
    return a.running
        + ":"
        + a.busy
        + ":"
        + a.candidate
        + ":"
        + a.owner
        + ":"
        + a.question.hashCode()
        + ":"
        + a.manual;
  }

  void status() {
    state.setText(a.status.isEmpty() ? "مدل دلخواهت را انتخاب کن" : a.status);
    details.setText(
        (a.manual ? "گراک دستی" : a.model.isEmpty() ? "بدون مدل" : a.model)
            + "   •   "
            + (a.bot.isEmpty() ? "ربات تنظیم نشده" : "@" + a.bot)
            + "   •   "
            + (a.running ? "روشن" : "متوقف"));
  }

  void show(int i) {
    active = i;
    last = tag();
    status();
    page.removeAllViews();
    scroll.scrollTo(0, 0);
    for (int n = 0; n < 3; n++) {
      tabs[n].setTextColor(col(i == n ? "FFFFFF" : muted));
      tabs[n].setBackground(box(i == n ? "007765" : paper, 14, i == n ? null : stroke));
    }
    if (a.broken) {
      card("حافظهٔ امن در دسترس نیست", "تنظیمات برنامه و قفل صفحه را بررسی کن.");
      return;
    }
    if (a.busy) {
      LinearLayout b = card("در حال انجام", "اگر مرورگر باز شد، پس از تأیید به رها برگرد.");
      add(b, new ProgressBar(this), 10);
      if (task != null) button(b, "لغو", false, () -> new Thread(task::cancel).start());
      return;
    }
    if (i != 2 && a.running) {
      button(
          card("پل روشن است", "برای تغییر تنظیمات ابتدا دریافت پیام را متوقف کن."),
          "مشاهدهٔ اجرا",
          true,
          () -> show(2));
      return;
    }
    if (i == 0) modelPage();
    else if (i == 1) botPage();
    else runPage();
  }

  interface Job {
    String run(Net n) throws Exception;
  }

  void job(String start, Job work) {
    if (a.busy) return;
    a.busy = true;
    task = new Net();
    final Net n = task;
    a.note(start);
    new Thread(
            () -> {
              String result;
              try {
                result = work.run(n);
              } catch (Exception ex) {
                result = Raha.message(ex);
              }
              final String note = n.stopped ? "عملیات لغو شد." : result;
              runOnUiThread(
                  () -> {
                    task = null;
                    a.busy = false;
                    a.note(note);
                  });
            })
        .start();
  }

  void confirm(String t, String prompt, Runnable fn) {
    AlertDialog d =
        new AlertDialog.Builder(this)
            .setTitle(t)
            .setMessage(prompt)
            .setNegativeButton("لغو", null)
            .setPositiveButton("تأیید", (x, w) -> fn.run())
            .create();
    d.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    d.show();
  }

  void modelPage() {
    LinearLayout desk=card("Grok Build  •  از طریق رایانه","روی رایانه در رها به گراک وارد شو و ربات را جفت کن. اینجا فقط نام کاربری ربات خودت را بنویس. رایانه باید روشن بماند. برای همین ربات دریافت پیام را روی گوشی فعال نکن.");
    EditText user=field(desk,"@YourRahaBot",false);
    user.setSingleLine(true);
    user.setText(a.get("desktop"));
    button(desk,"باز کردن ربات رایانه در تلگرام",true,()->{
      String name=user.getText().toString().trim().replaceFirst("^@","");
      if(!name.matches("(?i)[a-z][a-z0-9_]{1,28}bot")){toast("نام کاربری ربات معتبر نیست.");return;}
      a.save("desktop",name);
      open("https://t.me/"+name);
    });
    LinearLayout chooser=card("حساب فعال  •  "+a.profile,"هر حساب ورود و مدل جدا دارد. فقط برای مالک همین ربات حساب اضافه کن.");
    button(chooser,"انتخاب حساب",false,()->new AlertDialog.Builder(this).setTitle("حساب‌های این دستگاه")
       .setItems(new String[]{"حساب ۱","حساب ۲","حساب ۳","حساب ۴","حساب ۵"},(d,i)->{a.select(i+1);show(0);}).show());
    boolean sendFiles="yes".equals(a.get("files"));
    button(chooser,sendFiles?"توقف ارسال پیوست":"اجازهٔ ارسال پیوست به ChatGPT",false,()->{
      if(sendFiles){a.save("files","");show(0);}
      else confirm("ارسال فایل","عکس، PDF و متن تا ۴ مگابایت از ربات به مدل فعال این حساب ارسال شوند؟ پذیرش فایل به مدل بستگی دارد. هر فایل یک درخواست است.",()->{a.save("files","yes");show(0);});
    });
    boolean linked = !a.get("access").isEmpty();
    LinearLayout p =
        card(
            "ChatGPT  •  اشتراک شخصی",
            linked
                ? "ورود ثبت شد. مدل‌های حساب را دریافت و یکی را آزمایش کن."
                : "با مرورگر وارد حساب خودت شو. کلید API لازم نیست. دسترسی به مدل به مجوز حساب"
                    + " بستگی دارد.");
    button(
        p,
        linked ? "دریافت مدل‌های حساب" : "ورود با ChatGPT",
        true,
        () ->
            job(
                linked ? "دریافت مدل‌ها…" : "منتظر تأیید مرورگر…",
                n -> {
                  Plan plan = new Plan(a, n);
                  if (!linked) plan.login(url -> runOnUiThread(() -> open(url)));
                  List<String> list = plan.models();
                  a.catalog.clear();
                  a.catalog.addAll(list);
                  return "مدل را انتخاب و آزمایش کن.";
                }));
    if (linked && !a.catalog.isEmpty()) {
      models = new Spinner(this);
      models.setAdapter(
          new ArrayAdapter<String>(
              this, android.R.layout.simple_spinner_dropdown_item, new ArrayList<>(a.catalog)));
      models.setSelection(Math.max(0, a.catalog.indexOf(a.model)));
      models.setBackground(box("E9F2EF", 10, null));
      models.setMinimumHeight(dp(50));
      add(p, models, 10);
      button(
          p,
          "آزمایش پاسخ و فعال‌سازی",
          true,
          () -> {
            String model = (String) models.getSelectedItem();
            confirm(
                "آزمایش مدل",
                "یک درخواست کوتاه از سهمیهٔ " + model + " مصرف شود؟",
                () ->
                    job(
                        "دریافت پاسخ…",
                        n -> {
                          new Plan(a, n).ask(model, "Only reply with OK.", new JSONArray());
                          if (n.stopped) throw new Info("توقف");
                          a.save("mode", "auto", "model", model);
                          a.model = model;
                          a.manual = false;
                          return "مدل فعال شد. به بخش تلگرام برو.";
                        }));
          });
    }
    if (linked) {
      button(
          p,
          "تمدید ورود",
          false,
          () ->
              job(
                  "منتظر تأیید مرورگر…",
                  n -> {
                    new Plan(a, n).login(url -> runOnUiThread(() -> open(url)));
                    a.catalog.clear();
                    return "دوباره مدل‌ها را دریافت کن.";
                  }));
      button(
          p,
          "خروج از ChatGPT",
          false,
          () ->
              confirm(
                  "خروج",
                  "نشست ذخیره‌شده پاک شود؟",
                  () ->
                      job(
                          "خروج…",
                          n -> {
                            new Plan(a, n).logout();
                            return "خروج انجام شد.";
                          })));
    }
    LinearLayout g =
        card(
            "Grok  •  انتقال دستی",
            "بدون کلید و بدون هرمس. پرسش را در بخش اجرا کپی کن، در گراک بپرس و پاسخ را برای ارسال"
                + " به تلگرام وارد کن.");
    button(
        g,
        a.manual ? "انتقال دستی روشن است" : "انتخاب گراک دستی",
        false,
        () -> {
          a.save("mode", "manual");
          a.manual = true;
          a.note("گراک دستی انتخاب شد. به بخش تلگرام برو.");
        });
    button(g, "باز کردن گراک", false, () -> open("https://grok.com/"));
    button(g,"بررسی آخرین نسخه در گیت‌هاب",false,()->open("https://github.com/Hosseinronaghi/Raha-Ai-Bridge/releases/latest"));

  }

  void botPage() {
    LinearLayout p =
        card(
            "ربات خصوصی تلگرام",
            "در BotFather با فرمان /newbot یک ربات بساز. برای جلوگیری از تداخل با رایانه از ربات"
                + " جداگانه استفاده کن.");
    button(p, "باز کردن BotFather", false, () -> open("https://t.me/BotFather"));
    if (a.bot.isEmpty()) {
      token = field(p, "توکن ربات", true);
      button(
          p,
          "بررسی و ذخیرهٔ امن",
          true,
          () -> {
            String t = token.getText().toString().trim();
            if (!t.matches("[0-9]{4,18}:[a-zA-Z0-9_-]{25,100}")) {
              a.note("قالب توکن ربات درست نیست.");
              return;
            }
            job(
                "بررسی ربات…",
                n -> {
                  JSONObject me = (JSONObject) n.tg(t, "getMe", obj()),
                      wh = (JSONObject) n.tg(t, "getWebhookInfo", obj());
                  if (!wh.optString("url").isEmpty())
                    throw new Info("ربات وب‌هوک فعال دارد. از ربات دیگری استفاده کن.");
                  String name = me.getString("username");
                  if (n.stopped) throw new Info("توقف");
                  a.save("token", t, "bot", name, "offset", "", "owner", "");
                  a.bot = name;
                  a.owner = 0;
                  return "ربات تأیید شد. در بخش اجرا جفت‌سازی کن.";
                });
          });
    } else {
      text(p, "@" + a.bot, 17, accent, true, 12);
      text(p, a.owner == 0 ? "در انتظار جفت‌سازی" : "مالک  " + a.owner, 14, fg, false, 4);
      button(p, "ادامه به اجرا", true, () -> show(2));
      button(
          p,
          "حذف اتصال این ربات",
          false,
          () ->
              confirm(
                  "حذف ربات",
                  "همهٔ مجوزها، اتصال ربات و تنظیمات پنج حساب از دستگاه حذف شوند؟",
                  () -> {
                    a.disconnect();
                    a.note("اتصال ربات پاک شد.");
                    show(1);
                  }));
    }
    card(
        "حریم خصوصی",
        "فقط پیام خصوصی مالک پردازش می‌شود. توکن ربات را در هیچ گفتگویی نفرست. اطلاعات ورود با"
            + " کلید دستگاه رمز می‌شوند.");
  }

  void startRelay() {
    if (a.running) return;
    if (Build.VERSION.SDK_INT >= 33
        && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != 0)
      requestPermissions(new String[] {"android.permission.POST_NOTIFICATIONS"}, 7);
    if (a.owner == 0) {
      a.pair = Plan.random();
      a.until = Plan.now() + 300;
    }
    a.status = "شروع سرویس…";
    status();
    try {
      startForegroundService(new Intent(this, Relay.class));
    } catch (Exception ex) {
      a.note("شروع سرویس ممکن نشد.");
    }
  }

  void runPage() {
    LinearLayout p =
        card(
            a.running ? "دریافت پیام" : "راه‌اندازی پل",
            a.manual
                ? "هر انتقال به گراک و ارسال پاسخ را خودت انجام می‌دهی."
                : "با شروع، پیام‌های جدید مالک و پیوست‌های مجاز برای پاسخ به مدل انتخابی می‌روند و سهمیه مصرف"
                    + " می‌کنند.");
    if (a.running) {
      if (a.owner == 0 && a.candidate == 0)
        button(
            p,
            "باز کردن ربات و زدن Start",
            true,
            () -> open("https://t.me/" + a.bot + "?start=" + a.pair));
      if (a.candidate != 0) {
        long id = a.candidate;
        button(
            p,
            "تأیید مالک  " + id,
            true,
            () ->
                confirm(
                    "تأیید مالک",
                    "فقط اگر همین حالا خودت Start را زدی و این شناسه متعلق به توست، ادامه بده.",
                    () -> {
                      if (!a.running || a.candidate != id || Plan.now() > a.until) {
                        a.note("مهلت تمام شد. سرویس را دوباره شروع کن.");
                        return;
                      }
                      a.save("owner", "" + id);
                      a.owner = id;
                      a.candidate = 0;
                      a.note("مالک تأیید شد. در تلگرام /ping بفرست.");
                    }));
      }
      button(
          p,
          "توقف دریافت پیام",
          false,
          () -> {
            stopService(new Intent(this, Relay.class));
            a.note("دریافت پیام متوقف شد.");
          });
      if (a.manual && !a.question.isEmpty()) {
        String q = a.question;
        LinearLayout m = card("پرسش تلگرام", q);
        button(
            m,
            "کپی پرسش و باز کردن گراک",
            false,
            () -> {
              ClipData clip = ClipData.newPlainText("Raha", q);
              if (Build.VERSION.SDK_INT >= 33) {
                PersistableBundle x = new PersistableBundle();
                x.putBoolean("android.content.extra.IS_SENSITIVE", true);
                clip.getDescription().setExtras(x);
              }
              getSystemService(android.content.ClipboardManager.class).setPrimaryClip(clip);
              open("https://grok.com/");
            });
        answer = field(m, "پاسخ گراک را اینجا وارد کن", false);
        button(
            m,
            "ارسال به تلگرام",
            true,
            () -> {
              String reply = answer.getText().toString().trim();
              if (reply.isEmpty()) return;
              confirm(
                  "ارسال پاسخ",
                  "متن به ربات خصوصی ارسال شود؟",
                  () ->
                      job(
                          "ارسال…",
                          n -> {
                            long own = a.owner;
                            if (!a.running || own == 0 || !q.equals(a.question))
                              throw new Info("پرسش تغییر کرده است.");
                            n.tell(a.get("token"), own, reply);
                            if (q.equals(a.question)) a.question = "";
                            return "ارسال انجام شد.";
                          }));
            });
      }
    } else if (!a.manual && a.model.isEmpty()) button(p, "انتخاب مدل", true, () -> show(0));
    else if (a.bot.isEmpty()) button(p, "اتصال ربات", true, () -> show(1));
    else
      button(
          p,
          a.owner == 0 ? "شروع جفت‌سازی" : "شروع دریافت پیام",
          true,
          () ->
              confirm(
                  "شروع",
                  "فقط یک دریافت‌کننده روشن باشد. پیام‌های پیش از شروع پردازش نمی‌شوند. ادامه"
                      + " می‌دهی؟",
                  this::startRelay));
    card(
        "دستورهای تلگرام",
        "/ping  آزمایش اتصال\n/status  وضعیت پل\n/new  پاک‌کردن گفتگو\n/temp  تغییر حالت موقت");
    card(
        "محدودیت نسخهٔ آزمایشی",
        "چهار نوبت آخر فقط در حافظهٔ اجرا می‌ماند. اندروید ممکن است سرویس پس‌زمینه را متوقف کند. در"
            + " اندروید ۱۵ به بالا، زمان اجرای پس‌زمینهٔ همگام‌سازی محدود است.");
  }

  protected void onDestroy() {
    if (a.changed == refresh) a.changed = null;
    super.onDestroy();
  }
}
