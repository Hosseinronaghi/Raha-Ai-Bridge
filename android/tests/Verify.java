package ir.raha.aibridge;

import static ir.raha.aibridge.Net.*;

import java.io.*;
import org.json.*;

public class Verify {
  static int count;

  static void ok(boolean value) {
    if (!value) throw new AssertionError();
    count++;
  }

  static long sender(long from, long chat, String type, boolean bot) throws Exception {
    return Relay.privateHuman(
        obj("from", obj("id", from, "is_bot", bot), "chat", obj("id", chat, "type", type)));
  }

  static String parse(String s) throws Exception {
    return Net.answer(new BufferedReader(new StringReader(s)));
  }

  public static void main(String[] args) throws Exception {
    ok(sender(88, 88, "private", false) == 88);
    ok(sender(88, 88, "private", true) == 0);
    ok(sender(88, 88, "group", false) == 0);
    ok(sender(88, 90, "private", false) == 0);
    ok(sender(0, 0, "private", false) == 0);
    String msg = "data: {\"type\":\"response.output_text.delta\",\"delta\":\"سلام\"}\n";
    String finish = "data: {\"type\":\"response.completed\",\"response\":{}}\n";
    ok(parse(msg + finish).equals("سلام"));
    try {
      parse(msg);
      throw new AssertionError();
    } catch (Raha.Info expected) {
      count++;
    }
    try {
      parse(msg + "data: {\"type\":\"response.failed\"}\n");
      throw new AssertionError();
    } catch (Raha.Info expected) {
      count++;
    }
    ok(form("example", "a&b/c +").equals("example=a%26b%2Fc+%2B"));
    ok(Plan.random().matches("[A-Za-z0-9_-]{43}"));
    ok(!Plan.random().equals(Plan.random()));
    try {
      new Net().tg("bad", "getMe", obj());
      throw new AssertionError();
    } catch (Raha.Info expected) {
      count++;
    }
    ok(Relay.retryDelay(1)==1500&&Relay.retryDelay(80)==60000);
    ok(attachment("سلام".getBytes("UTF-8"),"a.txt","بخوان").toString().contains("سلام"));
    ok(attachment("%PDF-123".getBytes("UTF-8"),"a.pdf","a").toString().contains("input_file"));
    try{attachment(new byte[]{1,2},"fake.png","test");throw new AssertionError();}
    catch(Raha.Info expected){count++;}
    System.out.println(count + " offline checks passed");
  }
}
