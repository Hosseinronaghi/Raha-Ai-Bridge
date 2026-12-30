package ir.raha.aibridge;

import static java.nio.charset.StandardCharsets.UTF_8;

import android.app.Application;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.security.*;
import java.util.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;

public final class Raha extends Application {
  private static final String ALIAS = "raha.v1";
  private SecretKey key;
  private SharedPreferences store;
  volatile boolean running = false, busy = false, broken = false;
  volatile String status = "", question = "", pair = "";
  volatile long until, candidate;
  volatile Runnable changed;
  volatile boolean manual;
  volatile String bot = "", model = "";
  volatile long owner;
  final List<String> catalog = new ArrayList<>();

  volatile int profile = 1;
  String keyName(String name) {
    switch(name) {
      case "access": case "refresh": case "id": case "client": case "sub": case "scopes":
      case "host": case "expiry": case "model": case "mode": case "files":
        return profile+"."+name;
      default:return name;
    }
  }

  synchronized void select(int n) {
    if(running||busy||n<1||n>5)return;
    save("profile",""+n);
    profile=n;
    model=get("model");
    manual="manual".equals(get("mode"));
    catalog.clear();
    question="";
    note("حساب "+n+" انتخاب شد.");
  }

  synchronized void disconnect() {
    if(running||busy) return;
    if(!store.edit().clear().commit())throw new IllegalStateException();
    profile=1;
    model=bot=question=pair="";
    catalog.clear();
    owner=candidate=0;
    manual=false;
  }

  void refresh() {
    Runnable r = changed;
    if (r != null) r.run();
  }

  void note(String s) {
    status = s;
    refresh();
  }

  public void onCreate() {
    super.onCreate();
    try {
      store = getSharedPreferences("vault", MODE_PRIVATE);
      KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
      ks.load(null);
      if (!ks.containsAlias(ALIAS)) {
        KeyGenerator kg = KeyGenerator.getInstance("AES", "AndroidKeyStore");
        kg.init(
            new KeyGenParameterSpec.Builder(
                    ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256)
                .setBlockModes("GCM")
                .setEncryptionPaddings("NoPadding")
                .build());
        kg.generateKey();
      }
      key = (SecretKey) ks.getKey(ALIAS, null);
      if(!get("profile").isEmpty())profile=Integer.parseInt(get("profile"));
      model = get("model");
      bot = get("bot");
      owner = Long.parseLong("0" + get("owner"));
      manual = "manual".equals(get("mode"));
    } catch (Exception e) {
      broken = true;
      status = "خواندن حافظهٔ امن ممکن نشد. برنامه را دوباره باز کن.";
    }
  }

  synchronized String get(String name) {
    try {
      name=keyName(name);
      String value = store.getString(name, null);
      if (value == null) return "";
      byte[] b = Base64.getDecoder().decode(value);
      Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
      c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, b, 0, 12));
      c.updateAAD(name.getBytes(UTF_8));
      return new String(c.doFinal(b, 12, b.length - 12), UTF_8);
    } catch (Exception e) {
      throw new IllegalStateException();
    }
  }

  synchronized void save(String... pairs) {
    try {
      SharedPreferences.Editor ed = store.edit();
      for (int i = 0; i < pairs.length; i += 2) {
        String name = keyName(pairs[i]), value = pairs[i + 1];
        if (value.isEmpty()) {
          ed.remove(name);
          continue;
        }
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, key);
        c.updateAAD(name.getBytes(UTF_8));
        byte[] data = c.doFinal(value.getBytes(UTF_8)), iv = c.getIV();
        if (iv.length != 12) throw new IllegalStateException();
        byte[] out = Arrays.copyOf(iv, iv.length + data.length);
        System.arraycopy(data, 0, out, 12, data.length);
        ed.putString(name, Base64.getEncoder().encodeToString(out));
      }
      if (!ed.commit()) throw new IllegalStateException();
    } catch (Exception e) {
      throw new IllegalStateException();
    }
  }

  static class Info extends Exception {
    Info(String s) {
      super(s);
    }
  }

  static String message(Exception e) {
    if (e instanceof Info) return e.getMessage();
    if (e instanceof java.net.SocketTimeoutException)
      return "زمان انتظار تمام شد. اتصال را بررسی کن.";
    if (e instanceof java.io.IOException)
      return "ارتباط برقرار نشد. اینترنت و دسترسی به سرویس را بررسی کن.";
    return "عملیات کامل نشد. تنظیمات را بررسی کن.";
  }
}
