package ir.raha.aibridge;

import static ir.raha.aibridge.Plan.*;
import static java.nio.charset.StandardCharsets.UTF_8;

import java.io.*;
import java.net.*;
import java.security.*;
import java.security.interfaces.RSAPublicKey;
import java.util.*;
import org.json.*;

// In-memory fixture, compiled separately, never packaged in the APK.
class Raha {
  static class Info extends Exception {
    Info(String t) {
      super(t);
    }
  }

  final Map<String, String> memory = new HashMap<>();
  final List<String> catalog = new ArrayList<>();
  String model = "";

  String get(String k) {
    return memory.getOrDefault(k, "");
  }

  void save(String... kv) {
    for (int i = 0; i < kv.length; i += 2) memory.put(kv[i], kv[i + 1]);
  }
}

public class Flow extends Net {
  String challenge, nonce;
  KeyPair kp;
  boolean revoked, grant = true;

  static void ok(boolean v) {
    if (!v) throw new AssertionError();
  }

  static Map<String, String> parse(String encoded) throws Exception {
    Map<String, String> m = new HashMap<>();
    for (String f : encoded.split("&")) {
      String[] kv = f.split("=", 2);
      m.put(kv[0], URLDecoder.decode(kv[1], "UTF-8"));
    }
    return m;
  }

  JSONObject request(String url, String token, String type, String data, boolean stream)
      throws Exception {
    if (url.endsWith("/oauth/token")) {
      Map<String, String> p = parse(data);
      ok("fixture".equals(p.get("client_id")));
      ok(API.equals(p.get("resource")));
      if (p.get("grant_type").equals("refresh_token")) {
        ok("r1".equals(p.get("refresh_token")));
        return obj(
            "token_type",
            "Bearer",
            "access_token",
            "new",
            "refresh_token",
            "r2",
            "expires_in",
            450);
      }
      ok(
          challenge.equals(
              enc(
                  MessageDigest.getInstance("SHA-256")
                      .digest(p.get("code_verifier").getBytes(UTF_8)))));
      String head = enc(obj("alg", "RS256", "kid", "offline").toString().getBytes(UTF_8));
      String body =
          enc(
              obj("iss", ISS, "aud", "fixture", "nonce", nonce, "sub", "demo", "exp", now() + 90)
                  .toString()
                  .getBytes(UTF_8));
      Signature s = Signature.getInstance("SHA256withRSA");
      s.initSign(kp.getPrivate());
      s.update((head + "." + body).getBytes(UTF_8));
      return obj(
          "token_type",
          "Bearer",
          "access_token",
          "offline",
          "refresh_token",
          "r1",
          "expires_in",
          300,
          "scope",
          grant ? USE : "openid",
          "id_token",
          head + "." + body + "." + enc(s.sign()));
    }
    if (url.endsWith("jwks.json")) {
      RSAPublicKey k = (RSAPublicKey) kp.getPublic();
      return obj(
          "keys",
          new JSONArray()
              .put(
                  obj(
                      "kty",
                      "RSA",
                      "kid",
                      "offline",
                      "n",
                      enc(k.getModulus().toByteArray()),
                      "e",
                      enc(k.getPublicExponent().toByteArray()))));
    }
    if (url.endsWith("/models"))
      return obj(
          "models",
          new JSONArray()
              .put(obj("visibility", "list", "slug", "test"))
              .put(obj("visibility", "hidden", "slug", "none")));
    if (url.endsWith("/responses")) {
      ok(stream && !new JSONObject(data).getBoolean("store"));
      return obj("answer", "درود");
    }
    if (url.endsWith("/revoke")) {
      revoked = true;
      return obj();
    }
    throw new AssertionError();
  }

  void launch(String url) {
    try {
      Map<String, String> q = parse(new URI(url).getRawQuery());
      nonce = q.get("nonce");
      challenge = q.get("code_challenge");
      URI dest = new URI(q.get("redirect_uri"));
      ok(dest.getHost().equals("127.0.0.1"));
      try (Socket s = new Socket(dest.getHost(), dest.getPort())) {
        s.getOutputStream()
            .write(
                ("GET "
                        + dest.getPath()
                        + "?state="
                        + q.get("state")
                        + "&code=fixture&client_id=fixture HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")
                    .getBytes(UTF_8));
        s.getOutputStream().flush();
      }
    } catch (Exception e) {
      throw new RuntimeException(e);
    }
  }

  public static void main(String[] args) throws Exception {
    Flow n = new Flow();
    KeyPairGenerator gen = KeyPairGenerator.getInstance("RSA");
    gen.initialize(2048);
    n.kp = gen.generateKeyPair();
    Raha db = new Raha();
    Plan p = new Plan(db, n);
    p.login(n::launch);
    ok("demo".equals(db.get("sub")));
    ok(p.models().equals(Arrays.asList("test")));
    ok("درود".equals(p.ask("test", "سلام", new JSONArray())));
    db.save("expiry", "8");
    ok(p.token().equals("new") && db.get("refresh").equals("r2"));
    p.logout();
    ok(n.revoked && db.get("access").isEmpty());
    n.grant = false;
    try {
      p.login(n::launch);
      throw new AssertionError();
    } catch (Raha.Info expected) {
      ok(db.get("access").isEmpty());
    }
    System.out.println(
        "PASS offline browser callback, PKCE, signed identity, model visibility, response, renewal,"
            + " logout, denied plan");
  }
}
