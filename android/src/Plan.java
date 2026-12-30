package ir.raha.aibridge;

import static ir.raha.aibridge.Net.*;
import static ir.raha.aibridge.Raha.Info;
import static java.nio.charset.StandardCharsets.UTF_8;

import java.io.*;
import java.math.BigInteger;
import java.net.*;
import java.security.*;
import java.security.spec.RSAPublicKeySpec;
import java.util.*;
import org.json.*;

final class Plan {
  final Raha a;
  final Net net;
  static final String USE = "chatgpt.tokens.use.direct", FORM = "application/x-www-form-urlencoded";

  Plan(Raha app, Net n) {
    a = app;
    net = n;
  }

  static String enc(byte[] b) {
    return Base64.getUrlEncoder().withoutPadding().encodeToString(b);
  }

  static byte[] dec(String s) {
    return Base64.getUrlDecoder().decode(s);
  }

  static String random() {
    byte[] b = new byte[32];
    new SecureRandom().nextBytes(b);
    return enc(b);
  }

  static long now() {
    return System.currentTimeMillis() / 1000;
  }

  static void check(boolean ok) throws Info {
    if (!ok) throw new Info("مجوز یا هویت حساب تأیید نشد. دوباره وارد شو.");
  }

  static String verify(String jwt, JSONArray keys, String client, String nonce, String expected)
      throws Exception {
    String[] p = jwt.split("\\.");
    check(p.length == 3);
    JSONObject hdr = new JSONObject(new String(dec(p[0]), UTF_8));
    check("RS256".equals(hdr.getString("alg")) && !hdr.has("crit"));
    boolean signed = false;
    for (int i = 0; i < keys.length(); i++) {
      JSONObject k = keys.getJSONObject(i);
      if (!hdr.getString("kid").equals(k.optString("kid"))
          || !k.optString("kty").equals("RSA")
          || !"sig".equals(k.optString("use", "sig"))
          || !"RS256".equals(k.optString("alg", "RS256"))) continue;
      RSAPublicKeySpec spec =
          new RSAPublicKeySpec(
              new BigInteger(1, dec(k.getString("n"))), new BigInteger(1, dec(k.getString("e"))));
      Signature sig = Signature.getInstance("SHA256withRSA");
      sig.initVerify(KeyFactory.getInstance("RSA").generatePublic(spec));
      sig.update((p[0] + "." + p[1]).getBytes(UTF_8));
      signed = sig.verify(dec(p[2]));
      break;
    }
    check(signed);
    JSONObject id = new JSONObject(new String(dec(p[1]), UTF_8));
    JSONArray aud = id.optJSONArray("aud");
    if (aud == null) aud = new JSONArray().put(id.getString("aud"));
    boolean good = false;
    for (int i = 0; i < aud.length(); i++) good |= client.equals(aud.getString(i));
    check(good && ((aud.length() == 1 && !id.has("azp")) || client.equals(id.optString("azp"))));
    check(
        ISS.equals(id.getString("iss"))
            && id.getLong("exp") > now()
            && id.optLong("nbf") <= now() + 30);
    if (nonce != null) check(nonce.equals(id.getString("nonce")));
    String sub = id.getString("sub");
    check(!sub.isEmpty() && (expected.isEmpty() || expected.equals(sub)));
    return sub;
  }

  interface Launch {
    void open(String url);
  }

  void login(Launch launch) throws Exception {
    String host = a.get("host"),
        client = a.get("client"),
        v = random(),
        state = random(),
        nonce = random();
    if (host.isEmpty()) {
      host = "urn:uuid:" + UUID.randomUUID();
      a.save("host", host);
    }
    try (ServerSocket server = new ServerSocket(0, 4, InetAddress.getByName("127.0.0.1"))) {
      String local = "127.0.0.1:" + server.getLocalPort(),
          redirect = "http://" + local + "/auth/callback";
      String auth =
          form(
              "response_type",
              "code",
              "ext_agent_host_id",
              host,
              "client_id",
              client.isEmpty() ? "dynamic_agent_client" : client,
              "redirect_uri",
              redirect,
              "state",
              state,
              "nonce",
              nonce,
              "scope",
              "openid profile email offline_access resource.invoke " + USE,
              "resource",
              API,
              "code_challenge_method",
              "S256",
              "code_challenge",
              enc(MessageDigest.getInstance("SHA-256").digest(v.getBytes(UTF_8))));
      if (client.isEmpty()) auth += "&" + form("agent_name_hint", "Raha AI Bridge");
      else if (!a.get("id").isEmpty()) auth += "&" + form("id_token_hint", a.get("id"));
      launch.open(ISS + "/api/accounts/authorize?" + auth);
      long deadline = System.nanoTime() + 300000000000L;
      server.setSoTimeout(1200);
      while (System.nanoTime() < deadline && !net.stopped) {
        Socket accepted;
        try {
          accepted = server.accept();
        } catch (SocketTimeoutException timeout) {
          continue;
        }
        try (Socket socket = accepted) {
          socket.setSoTimeout(2200);
          BufferedReader in =
              new BufferedReader(new InputStreamReader(socket.getInputStream(), UTF_8));
          StringBuilder line = new StringBuilder();
          while (line.length() < 16384) {
            int b = in.read();
            if (b < 0 || b == 10) break;
            line.append((char) b);
          }
          String[] parts = line.toString().split(" ");
          if (parts.length != 3
              || !parts[0].equals("GET")
              || !parts[1].startsWith("/auth/callback?")) continue;
          Map<String, String> args = new HashMap<>();
          for (String field : parts[1].substring(parts[1].indexOf('?') + 1).split("&")) {
            String[] kv = field.split("=", 2);
            if (kv.length == 2)
              check(
                  args.put(URLDecoder.decode(kv[0], "UTF-8"), URLDecoder.decode(kv[1], "UTF-8"))
                      == null);
          }
          if (!state.equals(args.get("state"))) continue;
          socket
              .getOutputStream()
              .write(
                  "HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\nبرای مشاهدهٔ نتیجه به رها برگرد."
                      .getBytes(UTF_8));
          socket.shutdownOutput();
          check(
              !args.containsKey("error")
                  && args.containsKey("code")
                  && ISS.equals(args.getOrDefault("iss", ISS)));
          String actual = args.getOrDefault("client_id", client);
          check(
              !actual.isEmpty()
                  && !actual.equals("dynamic_agent_client")
                  && (client.isEmpty() || actual.equals(client)));
          if (client.isEmpty()) a.save("client", actual);
          exchange(
              actual,
              nonce,
              form(
                  "grant_type",
                  "authorization_code",
                  "code",
                  args.get("code"),
                  "redirect_uri",
                  redirect,
                  "code_verifier",
                  v));
          return;
        }
      }
      throw new Info("مهلت ورود پایان یافت.");
    }
  }

  void exchange(String client, String nonce, String fields) throws Exception {
    JSONObject t =
        net.request(
            ISS + "/api/accounts/oauth/token",
            null,
            FORM,
            fields + "&" + form("client_id", client, "resource", API),
            false);
    check("bearer".equalsIgnoreCase(t.getString("token_type")) && t.getInt("expires_in") > 0);
    String jwt = t.optString("id_token", ""), old = a.get("sub"), sub = old;
    if (nonce != null || !jwt.isEmpty())
      sub =
          verify(
              jwt,
              net.request(ISS + "/.well-known/jwks.json", null, null, null, false)
                  .getJSONArray("keys"),
              client,
              nonce,
              old);
    String scopes = t.optString("scope", nonce != null ? "" : a.get("scopes"));
    if (!Arrays.asList(scopes.split("\\s+")).contains(USE)) {
      a.save("access", "", "refresh", "", "model", "", "scopes", "");
      a.model = "";
      throw new Info("مجوز مصرف اشتراک صادر نشده است.");
    }
    a.save(
        "access",
        t.getString("access_token"),
        "expiry",
        "" + (now() + t.getLong("expires_in")),
        "sub",
        sub,
        "scopes",
        scopes,
        "id",
        jwt.isEmpty() ? a.get("id") : jwt,
        "refresh",
        t.optString("refresh_token", nonce == null ? a.get("refresh") : ""));
  }

  String token() throws Exception {
    synchronized (a) {
      if (a.get("access").isEmpty()) throw new Info("ابتدا با ChatGPT وارد شو.");
      if (Long.parseLong(a.get("expiry")) < now() + 90) {
        if (a.get("refresh").isEmpty()) throw new Info("نشست پایان یافت. دوباره وارد شو.");
        exchange(
            a.get("client"),
            null,
            form("grant_type", "refresh_token", "refresh_token", a.get("refresh")));
      }
      return a.get("access");
    }
  }

  void logout() throws Exception {
    String refresh = a.get("refresh"), client = a.get("client");
    a.save("access", "", "refresh", "", "model", "", "id", "", "expiry", "", "scopes", "");
    a.model = "";
    a.catalog.clear();
    if (!refresh.isEmpty())
      try {
        net.request(
            ISS + "/api/accounts/oauth/revoke",
            null,
            FORM,
            form("client_id", client, "token", refresh, "token_type_hint", "refresh_token"),
            false);
      } catch (Exception ex) {
        throw new Info("خروج محلی انجام شد. لغو دسترسی را در حساب هم بررسی کن.");
      }
  }

  ArrayList<String> models() throws Exception {
    JSONArray arr = net.request(API + "/models", token(), null, null, false).getJSONArray("models");
    ArrayList<String> list = new ArrayList<>();
    for (int i = 0; i < arr.length(); i++) {
      JSONObject m = arr.getJSONObject(i);
      if ("list".equals(m.optString("visibility")) && !m.optString("slug").isEmpty())
        list.add(m.getString("slug"));
    }
    if (list.isEmpty()) throw new Info("مدلی برای این حساب در دسترس نیست.");
    return list;
  }

  String ask(String model, String text, JSONArray history) throws Exception {
    return askContent(model,text,history);
  }

  String askContent(String model,Object content,JSONArray history) throws Exception {
    JSONArray input = new JSONArray(history.toString()).put(obj("role", "user", "content", content));
    return net.request(
            API + "/responses",
            token(),
            "application/json",
            obj(
                    "model",
                    model,
                    "instructions",
                    "Reply in the user's language. You are a text assistant. No tools are"
                        + " available.",
                    "stream",
                    true,
                    "store",
                    false,
                    "input",
                    input)
                .toString(),
            true)
        .getString("answer");
  }
}
