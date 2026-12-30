#!/usr/bin/env python3
"""Telegram <-> Muse bridge daemon .

Long-polls a dedicated Telegram bot, queues allowlisted private-chat
messages as files for a Muse worker (woken by a hook), and delivers the
worker's reply files back to Telegram. Stdlib only.

Token: never on disk. Fetched per call as a short-lived Muse credential
surrogate (custom.telegram-bridge) via authd; egress swaps in the real
bot token. Fallback for local tests: TELEGRAM_BOT_TOKEN env var.
"""
from __future__ import annotations

import fcntl
import json
import mimetypes
import os
import re
import signal
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timezone
from pathlib import Path

BASE = Path(__file__).resolve().parent
QUEUE = BASE / "queue"
OUTBOX = BASE / "outbox"
API = "https://api.telegram.org"
CREDENTIAL_NAME = os.environ.get("BRIDGE_CREDENTIAL", "custom.telegram-bridge")
MAX_RESP = 10 * 1024 * 1024
MEDIA_KINDS = ("photo", "voice", "audio", "video", "animation",
               "document", "video_note", "sticker")
EXT = {"photo": ".jpg", "voice": ".ogg", "audio": ".mp3", "video": ".mp4",
       "animation": ".mp4", "video_note": ".mp4", "sticker": ".webp",
       "document": ""}
RLM = "\u200f"


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def atomic_write(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{uuid.uuid4().hex[:8]}.tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def load_json(path: Path, default=None):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except Exception:
        return default


def scrub(text) -> str:
    t = str(text)
    t = re.sub(r"bot\d{5,}:[\w-]{20,}", "bot<redacted>", t)
    t = re.sub(r"hsurr:[\w:.-]+", "<redacted>", t)
    return t


def split_text(text: str, limit: int = 4000) -> list[str]:
    chunks, cur = [], ""
    for para in text.split("\n"):
        while len(para) > limit:
            if cur:
                chunks.append(cur)
                cur = ""
            chunks.append(para[:limit])
            para = para[limit:]
        if len(cur) + len(para) + 1 > limit:
            chunks.append(cur)
            cur = para
        else:
            cur = f"{cur}\n{para}" if cur else para
    if cur:
        chunks.append(cur)
    return chunks or [""]


def rtl_wrap(text: str) -> str:
    """Prefix lines containing RTL script with RLM so Telegram renders
    Persian lines right-aligned even when they start with Latin/digits."""
    out = []
    for line in text.split("\n"):
        if re.search(r"[\u0590-\u08FF]", line) and not line.startswith(RLM):
            line = RLM + line
        out.append(line)
    return "\n".join(out)


class Config:
    def __init__(self):
        data = load_json(BASE / "config.json", {}) or {}
        self.allowed_user_ids = [int(x) for x in data.get("allowed_user_ids", [])]
        self.history_limit = int(data.get("history_limit", 6))
        self.history_char_cap = int(data.get("history_char_cap", 800))
        self.max_download_mb = int(data.get("max_download_mb", 20))
        self.max_upload_mb = int(data.get("max_upload_mb", 50))
        self.claim_lease_seconds = int(data.get("claim_lease_seconds", 600))
        self.thinking_text = data.get("thinking_text", "…")
        if not self.allowed_user_ids:
            raise SystemExit("FATAL: config.json allowed_user_ids is empty")


class Telegram:
    def __init__(self, log):
        self.log = log
        self._cache: tuple[float, str] | None = None

    def _token(self) -> str:
        env = os.environ.get("TELEGRAM_BOT_TOKEN")
        if env:
            return env
        now = time.time()
        if self._cache and now - self._cache[0] < 60:
            return self._cache[1]
        sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
        from dynamic_credentials import dynamic_credential_entry
        surrogate = dynamic_credential_entry(CREDENTIAL_NAME)["surrogate"]
        self._cache = (now, surrogate)
        return surrogate

    def _url(self, method: str) -> str:
        # Token/surrogate as one clean path segment (bot<token>).
        segment = urllib.parse.quote(f"bot{self._token()}", safe="")
        return urllib.parse.unquote(f"{API}/{segment}/{method}")

    def call(self, method: str, payload: dict | None = None,
             timeout: float = 35, retries: int = 3,
             multipart: tuple[bytes, str] | None = None) -> dict:
        result: dict = {"ok": False, "description": "not attempted"}
        for attempt in range(retries + 1):
            try:
                if multipart:
                    data, ctype = multipart
                    req = urllib.request.Request(
                        self._url(method), data=data,
                        headers={"Content-Type": ctype})
                else:
                    req = urllib.request.Request(
                        self._url(method),
                        data=json.dumps(payload or {}).encode(),
                        headers={"Content-Type": "application/json"})
                with urllib.request.urlopen(req, timeout=timeout) as r:
                    body = r.read(MAX_RESP + 1)
                if len(body) > MAX_RESP:
                    return {"ok": False, "description": "response too large"}
                result = json.loads(body.decode())
            except urllib.error.HTTPError as e:
                try:
                    result = json.loads(e.read(MAX_RESP + 1).decode())
                    result.setdefault("error_code", e.code)
                except Exception:
                    result = {"ok": False, "description": f"HTTP {e.code}",
                              "error_code": e.code}
            except Exception as e:  # network, timeout, surrogate fetch
                result = {"ok": False, "description": scrub(e)[:200],
                          "network_error": True}
            if result.get("ok"):
                return result
            code = result.get("error_code")
            if code == 409:
                return result
            retryable = result.get("network_error") or code == 429 or \
                (isinstance(code, int) and code >= 500)
            if not retryable or attempt >= retries:
                return result
            retry_after = (result.get("parameters") or {}).get("retry_after")
            wait = min(float(retry_after) + 0.5, 120.0) \
                if isinstance(retry_after, (int, float)) and retry_after > 0 \
                else min(2 ** attempt, 30)
            self.log(f"api {method} retry {attempt + 1} in {wait:.0f}s: "
                     f"{scrub(result.get('description'))}")
            time.sleep(wait)
        return result

    def send_file(self, chat_id: int, kind: str, path: Path,
                  caption: str | None = None) -> dict:
        method = {"photo": "sendPhoto", "voice": "sendVoice",
                  "audio": "sendAudio", "video": "sendVideo",
                  "animation": "sendAnimation"}.get(kind, "sendDocument")
        field = kind if kind in ("photo", "voice", "audio", "video",
                                 "animation") else "document"
        boundary = "----bridge" + uuid.uuid4().hex
        parts: list[bytes] = []

        def add(name, value):
            parts.append(f"--{boundary}\r\nContent-Disposition: form-data; "
                         f'name="{name}"\r\n\r\n{value}\r\n'.encode())

        add("chat_id", chat_id)
        if caption:
            add("caption", caption[:1024])
        mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        parts.append(
            f"--{boundary}\r\nContent-Disposition: form-data; "
            f'name="{field}"; filename="{path.name}"\r\n'
            f"Content-Type: {mime}\r\n\r\n".encode()
            + path.read_bytes() + b"\r\n")
        parts.append(f"--{boundary}--\r\n".encode())
        return self.call(method, timeout=120,
                         multipart=(b"".join(parts),
                                    f"multipart/form-data; boundary={boundary}"))

    def download(self, file_id: str, dest: Path, max_bytes: int) -> dict:
        info = self.call("getFile", {"file_id": file_id}, timeout=20)
        if not info.get("ok"):
            return {"ok": False, "description": info.get("description")}
        res = info.get("result") or {}
        if (res.get("file_size") or 0) > max_bytes:
            return {"ok": False, "description": "file too large"}
        segment = urllib.parse.quote(f"bot{self._token()}", safe="")
        url = urllib.parse.unquote(
            f"{API}/file/{segment}/{res.get('file_path', '')}")
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                data = r.read(max_bytes + 1)
        except Exception as e:
            return {"ok": False, "description": scrub(e)[:200]}
        if len(data) > max_bytes:
            return {"ok": False, "description": "file too large"}
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_name(f".{dest.name}.tmp")
        tmp.write_bytes(data)
        tmp.replace(dest)
        return {"ok": True, "path": str(dest), "bytes": len(data)}


class Bridge:
    def __init__(self):
        self.cfg = Config()
        for d in ("requests", "replies", "claims", "outbound", "failed",
                  "media"):
            (QUEUE / d).mkdir(parents=True, exist_ok=True)
        OUTBOX.mkdir(parents=True, exist_ok=True)
        self.tg = Telegram(self.log)
        self._stop = threading.Event()
        self._thinking: dict[str, dict] = {}
        self._media_sem = threading.Semaphore(2)
        self.started_at = time.time()

    # -- logging / heartbeat -------------------------------------------
    def log(self, msg: str) -> None:
        line = f"{now_iso()} {scrub(msg)}"
        print(line, flush=True)
        try:
            fd = os.open(BASE / "daemon.log",
                         os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
            with os.fdopen(fd, "a", encoding="utf-8") as f:
                f.write(line + "\n")
            if (BASE / "daemon.log").stat().st_size > 2 * 1024 * 1024:
                tail = (BASE / "daemon.log").read_bytes()[-512 * 1024:]
                fd = os.open(BASE / "daemon.log",
                             os.O_WRONLY | os.O_TRUNC, 0o600)
                with os.fdopen(fd, "wb") as f:
                    f.write(tail[tail.find(b"\n") + 1:])
        except Exception:
            pass

    def heartbeat(self):
        try:
            (BASE / "heartbeat").write_text(str(int(time.time())))
        except OSError:
            pass

    # -- history ---------------------------------------------------------
    def history(self, chat_id: int) -> list[dict]:
        rows = []
        p = BASE / "history.jsonl"
        if p.exists():
            for line in p.read_text(encoding="utf-8").splitlines():
                try:
                    row = json.loads(line)
                except Exception:
                    continue
                if row.get("chat_id") == chat_id:
                    rows.append({"role": row["role"],
                                 "text": row["text"][:self.cfg.history_char_cap]})
        return rows[-self.cfg.history_limit * 2:]

    def append_history(self, chat_id: int, role: str, text: str):
        if not text:
            return
        fd = os.open(BASE / "history.jsonl",
                     os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
        with os.fdopen(fd, "a", encoding="utf-8") as f:
            f.write(json.dumps({"chat_id": chat_id, "role": role,
                                "text": text[:4000], "at": now_iso()},
                               ensure_ascii=False) + "\n")

    def clear_history(self, chat_id: int):
        p = BASE / "history.jsonl"
        if not p.exists():
            return
        keep = [ln for ln in p.read_text(encoding="utf-8").splitlines()
                if (load_json_str(ln) or {}).get("chat_id") != chat_id]
        p.write_text("\n".join(keep) + ("\n" if keep else ""),
                     encoding="utf-8")

    # -- queue helpers ---------------------------------------------------
    def cancelled(self) -> list[str]:
        data = load_json(BASE / "cancelled.json", [])
        return data if isinstance(data, list) else []

    def is_cancelled(self, rid: str) -> bool:
        return rid in self.cancelled()

    def cancel_all(self, chat_id: int) -> int:
        rids = []
        for path in sorted((QUEUE / "requests").glob("*.json")):
            req = load_json(path, {})
            if req.get("chat_id") != chat_id:
                continue
            rids.append(path.stem)
            path.unlink(missing_ok=True)
            (QUEUE / "claims" / f"{path.stem}.claim").unlink(missing_ok=True)
        if rids:
            atomic_write(BASE / "cancelled.json",
                         (self.cancelled() + rids)[-1000:])
        return len(rids)

    # -- sending ---------------------------------------------------------
    def send_text(self, chat_id: int, text: str, reply_to=None) -> bool:
        for i, chunk in enumerate(split_text(rtl_wrap(text))):
            payload = {"chat_id": chat_id, "text": chunk}
            if reply_to and i == 0:
                payload["reply_parameters"] = {
                    "message_id": reply_to,
                    "allow_sending_without_reply": True}
            r = self.tg.call("sendMessage", payload, timeout=20)
            if not r.get("ok"):
                self.log(f"sendMessage failed: {r.get('description')}")
                return False
        return True

    def validate_attachment(self, file_path) -> tuple[Path | None, str | None]:
        if not file_path or not isinstance(file_path, str):
            return None, "missing file_path"
        p = Path(file_path).expanduser()
        if not p.is_absolute():
            p = OUTBOX / p
        p = p.resolve()
        root = OUTBOX.resolve()
        if root not in p.parents:
            return None, "outside outbox"
        if p.name in ("config.json", "daemon.log", "history.jsonl",
                      "cancelled.json", "state.json") or \
                p.suffix == ".claim":
            return None, "protected file"
        if not p.is_file():
            return None, "not a file"
        if p.stat().st_size > self.cfg.max_upload_mb * 1024 * 1024:
            return None, "file too large"
        return p, None

    # -- inbound ---------------------------------------------------------
    def handle_message(self, msg: dict):
        chat = msg.get("chat") or {}
        sender = msg.get("from") or {}
        chat_id, user_id = chat.get("id"), sender.get("id")
        if user_id not in self.cfg.allowed_user_ids:
            self.log(f"ignored non-allowlisted user id={user_id} "
                     f"@{sender.get('username')}")
            return
        if chat.get("type") != "private" or chat_id != user_id:
            return  # private chats only
        text = (msg.get("text") or msg.get("caption") or "").strip()
        cmd = text.split()[0].split("@")[0].lower() if text.startswith("/") else ""
        if cmd == "/ping":
            self.send_text(chat_id, "pong 🗿", msg.get("message_id"))
            return
        if cmd in ("/start", "/help"):
            self.send_text(chat_id,
                           "سلام 👋 از تلگرام در خدمتم.\n"
                           "پیام، عکس، ویس یا فایل بفرست.\n"
                           "/status وضعیت پل\n/new شروع گفتگوی تازه\n"
                           "/cancel لغو درخواست‌های توی صف")
            return
        if cmd == "/status":
            q = len(list((QUEUE / "requests").glob("*.json")))
            up = int(time.time() - self.started_at)
            self.send_text(chat_id,
                           f"پل وصله ✅ صف: {q} | آپتایم: "
                           f"{up // 3600} ساعت و {(up % 3600) // 60} دقیقه")
            return
        if cmd == "/new":
            self.clear_history(chat_id)
            self.send_text(chat_id, "گفتگوی تازه شروع شد ✨")
            return
        if cmd == "/cancel":
            n = self.cancel_all(chat_id)
            self.send_text(chat_id,
                           f"{n} درخواست لغو شد." if n else "صف خالیه.")
            return

        rid = str(uuid.uuid4())
        has_media = any(k in msg for k in MEDIA_KINDS)
        req = {"id": rid, "chat_id": chat_id, "user_id": user_id,
               "message_id": msg.get("message_id"), "text": text,
               "history": self.history(chat_id),
               "reply_to": ({"text": ((msg.get("reply_to_message") or {})
                                      .get("text") or "")[:600]}
                            if msg.get("reply_to_message") else None),
               "media": {"kind": "pending"} if has_media else None,
               "media_pending": has_media,
               "location": msg.get("location"),
               "raw": msg, "created_at": now_iso()}
        atomic_write(QUEUE / "requests" / f"{rid}.json", req)
        self.append_history(chat_id, "user",
                            text or f"[{next((k for k in MEDIA_KINDS if k in msg), 'media')}]")
        self._thinking_start(rid, chat_id)
        self.log(f"queued {rid}")
        if has_media:
            threading.Thread(target=self._fill_media, args=(msg, rid),
                             daemon=True).start()

    def _fill_media(self, msg: dict, rid: str):
        with self._media_sem:
            kind = next((k for k in MEDIA_KINDS if k in msg), None)
            obj = msg.get(kind) if kind else None
            if kind == "photo" and isinstance(obj, list) and obj:
                obj = max(obj, key=lambda p: p.get("file_size") or 0)
            if not isinstance(obj, dict) or not obj.get("file_id"):
                media = {"kind": kind, "error": "no file_id"}
            else:
                ext = EXT.get(kind, "")
                if kind == "document" and obj.get("file_name"):
                    ext = Path(obj["file_name"]).suffix[:10] or ext
                dest = QUEUE / "media" / f"{rid}-{kind}{ext}"
                r = self.tg.download(obj["file_id"], dest,
                                     self.cfg.max_download_mb * 1024 * 1024)
                media = ({"kind": kind, "path": r["path"], "bytes": r["bytes"],
                          "mime_type": obj.get("mime_type"),
                          "duration": obj.get("duration"),
                          "file_name": obj.get("file_name")}
                         if r.get("ok") else
                         {"kind": kind, "error": r.get("description")})
        path = QUEUE / "requests" / f"{rid}.json"
        if self.is_cancelled(rid) or not path.exists():
            return
        req = load_json(path)
        if isinstance(req, dict):
            req["media"] = media
            req["media_pending"] = False
            atomic_write(path, req)
            self.log(f"media ready {rid}: {media.get('kind')}")

    def _thinking_start(self, rid: str, chat_id: int):
        self.tg.call("sendChatAction",
                     {"chat_id": chat_id, "action": "typing"},
                     timeout=10, retries=0)
        if self.cfg.thinking_text:
            r = self.tg.call("sendMessage",
                             {"chat_id": chat_id,
                              "text": self.cfg.thinking_text},
                             timeout=10, retries=0)
            if r.get("ok"):
                self._thinking[rid] = {
                    "chat_id": chat_id,
                    "message_id": (r.get("result") or {}).get("message_id")}

    def _thinking_clear(self, rid: str):
        info = self._thinking.pop(rid, None)
        if info and info.get("message_id"):
            self.tg.call("deleteMessage", info, timeout=10, retries=0)

    def _typing_loop(self):
        while not self._stop.wait(4):
            chats = set()
            for path in (QUEUE / "requests").glob("*.json"):
                req = load_json(path, {})
                if isinstance(req.get("chat_id"), int):
                    chats.add(req["chat_id"])
            for chat_id in chats:
                self.tg.call("sendChatAction",
                             {"chat_id": chat_id, "action": "typing"},
                             timeout=10, retries=0)

    # -- outbound ----------------------------------------------------------
    def deliver(self, path: Path, is_reply: bool):
        data = load_json(path)
        rid = path.stem
        if not isinstance(data, dict):
            os.replace(path, QUEUE / "failed" / path.name)
            return
        if is_reply and self.is_cancelled(rid):
            path.unlink(missing_ok=True)
            self._thinking_clear(rid)
            return
        chat_id = data.get("chat_id")
        if chat_id is None and is_reply:
            req = load_json(QUEUE / "requests" / f"{rid}.json", {})
            chat_id = req.get("chat_id")
        if chat_id not in self.cfg.allowed_user_ids:
            os.replace(path, QUEUE / "failed" / path.name)
            self.log(f"parked delivery to non-allowlisted chat {chat_id}")
            return
        st = data.setdefault("_delivery", {"attempts": 0, "next_try": 0})
        if time.time() < st.get("next_try", 0):
            return
        try:
            text = data.get("text")
            if text is not None and not isinstance(text, str):
                raise ValueError("text must be string")
            attachments = data.get("attachments") or []
            if text and not self.send_text(chat_id, text,
                                           data.get("reply_to_message_id")):
                raise RuntimeError("sendMessage failed")
            for att in attachments:
                p, err = self.validate_attachment(att.get("file_path"))
                if err:
                    raise ValueError(f"attachment blocked: {err}")
                r = self.tg.send_file(chat_id, att.get("type", "document"),
                                      p, att.get("caption"))
                if not r.get("ok"):
                    raise RuntimeError(f"send file failed: {r.get('description')}")
            if not text and not attachments:
                raise ValueError("empty delivery")
        except Exception as e:
            st["attempts"] = st.get("attempts", 0) + 1
            if st["attempts"] >= 8:
                os.replace(path, QUEUE / "failed" / path.name)
                self.log(f"parked {rid} after {st['attempts']} attempts: {e}")
                if is_reply:
                    self._thinking_clear(rid)
                    self.send_text(chat_id, "یه مشکلی تو تحویل جواب پیش اومد، دوباره بفرست 🙏")
            else:
                st["next_try"] = time.time() + min(2 ** st["attempts"], 300)
                atomic_write(path, data)
            return
        path.unlink(missing_ok=True)
        if is_reply:
            (QUEUE / "requests" / f"{rid}.json").unlink(missing_ok=True)
            (QUEUE / "claims" / f"{rid}.claim").unlink(missing_ok=True)
            self._thinking_clear(rid)
            if data.get("text"):
                self.append_history(chat_id, "assistant", data["text"])
        self.log(f"delivered {rid}")

    def _reply_loop(self):
        while not self._stop.wait(0.5):
            for path in sorted((QUEUE / "replies").glob("*.json")):
                try:
                    self.deliver(path, is_reply=True)
                except Exception as e:
                    self.log(f"reply loop error {path.name}: {scrub(e)}")
            for path in sorted((QUEUE / "outbound").glob("*.json")):
                try:
                    self.deliver(path, is_reply=False)
                except Exception as e:
                    self.log(f"outbound loop error {path.name}: {scrub(e)}")

    # -- main loop ---------------------------------------------------------
    def run(self) -> int:
        lock = open(BASE / "daemon.instance.lock", "w")
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            self.log("another daemon instance running; exiting")
            return 0
        (BASE / "daemon.pid").write_text(str(os.getpid()))
        for sig in (signal.SIGTERM, signal.SIGINT):
            signal.signal(sig, lambda *_: self._stop.set())

        me = self.tg.call("getMe", {}, timeout=15, retries=1)
        if me.get("ok"):
            self.log(f"bot online as @{(me.get('result') or {}).get('username')}")
        elif me.get("error_code") in (401, 404):
            raise SystemExit("FATAL: Telegram rejected the bot token")
        else:
            self.log(f"getMe inconclusive: {me.get('description')}; continuing")
        self.tg.call("setMyCommands", {"commands": [
            {"command": "start", "description": "شروع"},
            {"command": "status", "description": "وضعیت پل"},
            {"command": "new", "description": "گفتگوی تازه"},
            {"command": "cancel", "description": "لغو صف"},
            {"command": "ping", "description": "تست اتصال"},
        ]}, timeout=15, retries=0)

        state = load_json(BASE / "state.json", {}) or {}
        offset, seen = state.get("offset"), list(state.get("seen_update_ids", []))
        if not isinstance(offset, int):
            r = self.tg.call("getUpdates", {"offset": -1, "timeout": 0},
                             timeout=15, retries=0)
            result = r.get("result") or []
            offset = (result[-1].get("update_id", 0) + 1) if result else 0
            atomic_write(BASE / "state.json",
                         {"offset": offset, "seen_update_ids": seen})
            self.log(f"new state, backlog skipped offset={offset}")

        threading.Thread(target=self._reply_loop, daemon=True).start()
        threading.Thread(target=self._typing_loop, daemon=True).start()
        self.log("daemon start")
        failures: dict[int, int] = {}
        while not self._stop.is_set():
            self.heartbeat()
            r = self.tg.call("getUpdates",
                             {"offset": offset, "timeout": 25,
                              "allowed_updates": ["message"]},
                             timeout=35, retries=0)
            if not r.get("ok"):
                if r.get("error_code") == 409:
                    self.log("409 Conflict: another poller uses this token; wait 30s")
                    self._stop.wait(30)
                    continue
                wait = min(max(2, ((r.get("parameters") or {})
                                   .get("retry_after") or 0) + 1), 60)
                self.log(f"getUpdates error {r.get('description')}; wait {wait}s")
                self._stop.wait(wait)
                continue
            for upd in r.get("result", []):
                uid = upd.get("update_id")
                if isinstance(uid, int) and uid in seen:
                    offset = max(offset, uid + 1)
                    continue
                try:
                    if upd.get("message"):
                        self.handle_message(upd["message"])
                except Exception as e:
                    n = failures.get(uid, 0) + 1
                    failures[uid] = n
                    self.log(f"handle error update={uid} #{n}: {scrub(e)[:200]}")
                    if n < 3:
                        self._stop.wait(1)
                        break
                    self.log(f"poison update {uid} acked after 3 failures")
                failures.pop(uid, None)
                if isinstance(uid, int):
                    seen.append(uid)
                    offset = max(offset, uid + 1)
                    atomic_write(BASE / "state.json",
                                 {"offset": offset,
                                  "seen_update_ids": seen[-2000:]})
        self.log("daemon stopping")
        return 0


def load_json_str(s: str):
    try:
        return json.loads(s)
    except Exception:
        return None


def claim_pending(max_workers: int = 2) -> list[str]:
    """Used by the wake hook: atomically claim unclaimed ready requests."""
    cfg = Config()
    lease = cfg.claim_lease_seconds
    active = 0
    for p in (QUEUE / "claims").glob("*.claim"):
        if time.time() - p.stat().st_mtime <= lease:
            active += 1
    slots = max_workers - active
    claimed: list[str] = []
    if slots <= 0:
        return claimed
    cancelled = load_json(BASE / "cancelled.json", []) or []
    for path in sorted((QUEUE / "requests").glob("*.json"),
                       key=lambda p: p.stat().st_mtime):
        if len(claimed) >= slots:
            break
        req = load_json(path)
        if not isinstance(req, dict) or req.get("media_pending"):
            continue
        rid = path.stem
        if rid in cancelled or (QUEUE / "replies" / f"{rid}.json").exists():
            continue
        claim = QUEUE / "claims" / f"{rid}.claim"
        try:
            fd = os.open(claim, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            os.close(fd)
            claimed.append(rid)
        except FileExistsError:
            if time.time() - claim.stat().st_mtime > lease:
                os.utime(claim, None)  # stale lease takeover
                claimed.append(rid)
    return claimed


def pending_count() -> int:
    n = 0
    for path in (QUEUE / "requests").glob("*.json"):
        req = load_json(path)
        if isinstance(req, dict) and not req.get("media_pending"):
            n += 1
    return n


if __name__ == "__main__":
    if "--claim" in sys.argv:
        print(json.dumps({"claimed": claim_pending()}))
    elif "--pending" in sys.argv:
        print(json.dumps({"pending": pending_count()}))
    elif "--getme" in sys.argv:
        print(json.dumps(Telegram(print).call("getMe", {}, timeout=15,
                                              retries=0), ensure_ascii=False))
    else:
        raise SystemExit(Bridge().run())
