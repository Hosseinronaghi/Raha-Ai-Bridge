#!/usr/bin/env python3
"""Offline tests: no network, no token. Run: python3 tests/test_bridge.py"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import bridge as B

fails = []


def check(name, cond):
    print(("PASS " if cond else "FAIL ") + name)
    if not cond:
        fails.append(name)


# text utils
check("split long", all(len(c) <= 4000 for c in B.split_text("x" * 9000)))
check("split paragraphs", B.split_text("a\nb") == ["a\nb"])
check("rtl wrap", B.rtl_wrap("سلام").startswith(B.RLM))
check("rtl leaves latin", B.rtl_wrap("hello") == "hello")
check("scrub token", "AAE" not in B.scrub("bot123456:AAEabcdefghijklmnopqrstuvwxyz0123456789"))
check("scrub surrogate", "hsurr" not in B.scrub("hsurr:custom.telegram-bridge:xyz"))

# bridge with stubbed telegram
b = B.Bridge.__new__(B.Bridge)
b.cfg = B.Config()
b._thinking = {}
sent = []


class FakeTG:
    def call(self, method, payload=None, **kw):
        sent.append((method, payload))
        return {"ok": True, "result": {"message_id": 99}}

    def send_file(self, chat_id, kind, path, caption=None):
        sent.append(("send_file", kind, str(path)))
        return {"ok": True}


b.tg = FakeTG()
b.log = lambda m: None
check("allowlist from config", b.cfg.allowed_user_ids == [123456789])

# clean queue state
for d in ("requests", "replies", "claims", "outbound", "failed"):
    for p in (B.QUEUE / d).glob("*.json"):
        p.unlink()
    for p in (B.QUEUE / d).glob("*.claim"):
        p.unlink()
(B.BASE / "history.jsonl").unlink(missing_ok=True)
(B.BASE / "cancelled.json").unlink(missing_ok=True)

# stranger ignored
b.handle_message({"chat": {"id": 111, "type": "private"},
                  "from": {"id": 111, "username": "stranger"},
                  "text": "hi", "message_id": 1})
check("stranger ignored", not list((B.QUEUE / "requests").glob("*.json")))

# group ignored even for allowlisted user
b.handle_message({"chat": {"id": -100, "type": "supergroup"},
                  "from": {"id": 123456789}, "text": "hi", "message_id": 2})
check("group ignored", not list((B.QUEUE / "requests").glob("*.json")))

# ping answered locally, not queued
b.handle_message({"chat": {"id": 123456789, "type": "private"},
                  "from": {"id": 123456789}, "text": "/ping", "message_id": 3})
check("ping local", any(m == "sendMessage" for m, *_ in sent)
      and not list((B.QUEUE / "requests").glob("*.json")))

# real message queued with history
b.handle_message({"chat": {"id": 123456789, "type": "private"},
                  "from": {"id": 123456789}, "text": "سلام",
                  "message_id": 4})
reqs = list((B.QUEUE / "requests").glob("*.json"))
check("message queued", len(reqs) == 1)
req = json.loads(reqs[0].read_text())
check("request text", req["text"] == "سلام")
rid = req["id"]

# claim once, second claim empty (lease held)
check("claim", B.claim_pending() == [rid])
check("no double claim", B.claim_pending() == [])

# reply delivery + history append
B.atomic_write(B.QUEUE / "replies" / f"{rid}.json",
               {"text": "سلام داداش 👋"})
b.deliver(B.QUEUE / "replies" / f"{rid}.json", is_reply=True)
check("reply sent", any(m == "sendMessage" and "سلام داداش" in (p or {}).get("text", "")
                        for m, p in [(s[0], s[1]) for s in sent if len(s) > 1]))
check("request cleaned", not (B.QUEUE / "requests" / f"{rid}.json").exists())
hist = b.history(123456789)
check("history has both sides",
      [h["role"] for h in hist] == ["user", "assistant"])

# next request carries history
b.handle_message({"chat": {"id": 123456789, "type": "private"},
                  "from": {"id": 123456789}, "text": "خوبی؟", "message_id": 5})
req2 = json.loads(list((B.QUEUE / "requests").glob("*.json"))[0].read_text())
check("history in request", len(req2["history"]) == 2)

# attachment guard
p, err = b.validate_attachment("../../etc/passwd")
check("attachment escape blocked", p is None)
(B.OUTBOX / "t.txt").write_text("x")
p, err = b.validate_attachment("t.txt")
check("attachment in outbox ok", p is not None)
(B.OUTBOX / "t.txt").unlink()

# delivery to stranger parked
B.atomic_write(B.QUEUE / "outbound" / "x1.json",
               {"chat_id": 111, "text": "nope"})
b.deliver(B.QUEUE / "outbound" / "x1.json", is_reply=False)
check("stranger delivery parked",
      (B.QUEUE / "failed" / "x1.json").exists())
(B.QUEUE / "failed" / "x1.json").unlink()

# cancel
n = b.cancel_all(123456789)
check("cancel queued", n == 1 and b.is_cancelled(req2["id"]))

# cleanup test state
for d in ("requests", "replies", "claims", "outbound", "failed"):
    for p in (B.QUEUE / d).glob("*"):
        if p.is_file():
            p.unlink()
(B.BASE / "history.jsonl").unlink(missing_ok=True)
(B.BASE / "cancelled.json").unlink(missing_ok=True)

print(f"\n{len(fails)} failures" if fails else "\nALL PASS")
sys.exit(1 if fails else 0)
