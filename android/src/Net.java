package ir.raha.aibridge;

import static ir.raha.aibridge.Raha.Info;
import static java.nio.charset.StandardCharsets.UTF_8;

import java.io.*;
import java.net.*;
import java.util.*;
import org.json.*;

class Net {
  static final String API = "https://api.openai.com/v1", ISS = "https://auth.openai.com";
  volatile HttpURLConnection live;
  volatile boolean stopped;

  void cancel() {
    stopped = true;
    HttpURLConnection c = live;
    if (c != null) c.disconnect();
  }

  static String form(String... fields) throws Exception {
    StringBuilder b = new StringBuilder();
    for (int i = 0; i < fields.length; i += 2) {
      if (i > 0) b.append('&');
      b.append(fields[i]).append('=').append(URLEncoder.encode(fields[i + 1], "UTF-8"));
    }
    return b.toString();
  }

  static JSONObject obj(Object... fields) throws Exception {
    JSONObject j = new JSONObject();
    for (int i = 0; i < fields.length; i += 2) j.put((String) fields[i], fields[i + 1]);
    return j;
  }

  JSONObject request(String url, String token, String type, String data, boolean stream)
      throws Exception {
    if (stopped) throw new InterruptedIOException();
    HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
    live = h;
    try {
      if (stopped) throw new InterruptedIOException();
      h.setConnectTimeout(12000);
      h.setReadTimeout(stream ? 105000 : 28000);
      h.setInstanceFollowRedirects(false);
      h.setUseCaches(false);
      if (token != null) h.setRequestProperty("Authorization", "Bearer " + token);
      if (data != null) {
        byte[] bytes = data.getBytes(UTF_8);
        h.setRequestProperty("Content-Type", type);
        h.setDoOutput(true);
        h.setFixedLengthStreamingMode(bytes.length);
        try (OutputStream out = h.getOutputStream()) {
          out.write(bytes);
        }
      }
      int code = h.getResponseCode();
      if (code < 200 || code >= 300) {
        String service = url.startsWith("https://api.telegram.org/") ? "تلگرام" : "OpenAI";
        if (code == 409)
          throw new Info("ربات در برنامهٔ دیگری فعال است. دریافت‌کنندهٔ قبلی را متوقف کن.");
        throw new Info(
            service
                + " • "
                + code
                + " • "
                + (code == 429
                    ? "محدودیت مصرف یا درخواست"
                    : code == 401
                        ? "ورود یا توکن معتبر نیست"
                        : code == 403 ? "دسترسی مجاز نیست" : "درخواست پذیرفته نشد"));
      }
      try (BufferedReader in =
          new BufferedReader(new InputStreamReader(h.getInputStream(), UTF_8))) {
        if (stream) return obj("answer", answer(in));
        StringBuilder b = new StringBuilder();
        String l;
        while ((l = in.readLine()) != null) {
          b.append(l);
          if (b.length() > 4000000) throw new IOException();
        }
        return b.length() == 0 ? new JSONObject() : new JSONObject(b.toString());
      }
    } finally {
      live = null;
      h.disconnect();
    }
  }

  static String answer(BufferedReader in) throws Exception {
    StringBuilder b = new StringBuilder();
    String l;
    int bytes = 0;
    while ((l = in.readLine()) != null) {
      if ((bytes += l.length()) > 8000000) break;
      if (!l.startsWith("data:")) continue;
      String body = l.substring(5).trim();
      if (body.equals("[DONE]")) break;
      JSONObject e = new JSONObject(body);
      String t = e.optString("type");
      if (t.equals("response.output_text.delta") || t.equals("response.refusal.delta"))
        b.append(e.getString("delta"));
      if (t.equals("response.completed")) {
        if (b.length() == 0) {
          JSONArray output = e.getJSONObject("response").optJSONArray("output");
          for (int i = 0; output != null && i < output.length(); i++) {
            JSONObject m = output.getJSONObject(i);
            if (!"message".equals(m.optString("type"))) continue;
            JSONArray parts = m.getJSONArray("content");
            for (int n = 0; n < parts.length(); n++) {
              JSONObject p = parts.getJSONObject(n);
              b.append(p.optString("text", p.optString("refusal", "")));
            }
          }
        }
        if (b.toString().trim().length() > 0) return b.toString();
        break;
      }
      if (t.equals("error") || t.equals("response.failed") || t.equals("response.incomplete"))
        break;
    }
    throw new Info("پاسخ مدل ناقص بود. سهمیه یا دسترسی را بررسی کن.");
  }

  Object tg(String token, String method, JSONObject data) throws Exception {
    if (!token.matches("[0-9]{4,18}:[a-zA-Z0-9_-]{25,100}"))
      throw new Info("قالب توکن ربات درست نیست.");
    JSONObject r =
        request(
            "https://api.telegram.org/bot" + token + "/" + method,
            null,
            "application/json",
            data.toString(),
            false);
    if (!r.optBoolean("ok")) throw new Info("خطای تلگرام");
    return r.get("result");
  }

  static Object attachment(byte[] bytes,String name,String text) throws Exception {
    if(bytes.length==0 || bytes.length>4*1024*1024)throw new Info("حداکثر حجم پیوست ۴ مگابایت است.");
    if(name.matches("(?i).+\\.(txt|md|csv)")){
      if(bytes.length>100000)throw new Info("متن باید کمتر از ۱۰۰ کیلوبایت باشد.");
      String body=UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(bytes)).toString();
      if(body.indexOf('\0')>=0)throw new Info("فایل متنی UTF-8 بفرست.");
      return text+"\n<document>\n"+body+"\n</document>";
    }
    boolean pdf=name.toLowerCase(Locale.ROOT).endsWith(".pdf")&&new String(bytes,0,Math.min(5,bytes.length),UTF_8).equals("%PDF-");
    boolean png=bytes.length>8&&bytes[0]==(byte)137&&bytes[1]==80&&bytes[2]==78&&bytes[3]==71;
    boolean jpg=bytes.length>3&&bytes[0]==-1&&bytes[1]==-40&&bytes[2]==-1;
    if(!pdf&&!png&&!jpg)throw new Info("عکس، PDF یا فایل متنی بفرست.");
    String data="data:"+(pdf?"application/pdf":png?"image/png":"image/jpeg")+";base64,"+Base64.getEncoder().encodeToString(bytes);
    return new JSONArray().put(obj("type","input_text","text",text)).put(pdf?
      obj("type","input_file","filename","raha.pdf","file_data",data):
      obj("type","input_image","image_url",data));
  }

  Object file(String token,JSONObject m) throws Exception {
    JSONArray pics=m.optJSONArray("photo");
    JSONObject doc=pics!=null?pics.getJSONObject(pics.length()-1):m.getJSONObject("document");
    if(doc.optLong("file_size",0)>4194304)throw new Info("حداکثر حجم پیوست ۴ مگابایت است.");
    JSONObject f=(JSONObject)tg(token,"getFile",obj("file_id",doc.getString("file_id")));
    String path=f.getString("file_path");
    if(!path.matches("[A-Za-z0-9_/-]+\\.[A-Za-z0-9]{1,10}")||stopped)throw new IOException();
    HttpURLConnection c=(HttpURLConnection)new URL("https://api.telegram.org/file/bot"+token+"/"+path).openConnection();
    live=c;
    try{
      c.setInstanceFollowRedirects(false);
      c.setReadTimeout(25000);
      c.setConnectTimeout(12000);
      if(stopped||c.getResponseCode()!=200)throw new IOException();
      try(InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
        byte[] b=new byte[16384];
        int n;
        while((n=in.read(b))>=0){
          if(stopped||out.size()+n>4194304)throw new IOException();
          out.write(b,0,n);
        }
        return attachment(out.toByteArray(),doc.optString("file_name",path),m.optString("caption","این فایل را توضیح بده."));
      }
    }finally{live=null;c.disconnect();}
  }

  void tell(String token, long owner, String text) throws Exception {
    if (owner <= 0) throw new Info("مالک تأیید نشده است.");
    while (!text.isEmpty()) {
      int n = Math.min(3900, text.length());
      if (Character.isHighSurrogate(text.charAt(n - 1))) n--;
      if (n == 0) break;
      tg(
          token,
          "sendMessage",
          obj(
              "chat_id",
              owner,
              "text",
              text.substring(0, n),
              "link_preview_options",
              obj("is_disabled", true)));
      text = text.substring(n);
      if (!text.isEmpty()) Thread.sleep(1050);
    }
  }
}
