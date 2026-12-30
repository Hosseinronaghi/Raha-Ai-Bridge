#!/usr/bin/env python3
"""Linux scheduler entrypoint and compatibility launcher. Only Node polls Telegram."""
import argparse
import json
import os
from pathlib import Path
import time
import uuid

BASE = Path(__file__).resolve().parent
HOME = Path(os.getenv("RAHA_HOME", Path.home() / ".raha-ai-bridge"))
ROOT = Path(os.getenv("RAHA_MUSE_DIR", HOME / "muse"))


def ready(root, claim=False, lease=600):
    import fcntl
    q = root / "queue"
    for sub in ("claims", "requests", "replies"):
        (q / sub).mkdir(mode=0o700, parents=True, exist_ok=True)
    ids = []
    with (q / "scheduler.lock").open("a") as guard:
        fcntl.flock(guard, fcntl.LOCK_EX)
        for req in (q / "requests").glob("*.json"):
            try:
                rid = str(uuid.UUID(req.stem))
                if req.stem != rid or (q / "replies" / req.name).exists():
                    continue
                if json.loads(req.read_text(encoding="utf-8")).get("media_pending"):
                    continue
                lock = q / "claims" / (rid + ".claim")
                if lock.exists() and time.time() - lock.stat().st_mtime <= lease:
                    continue
                if claim:
                    lock.touch(mode=0o600)
                ids.append(rid)
            except (OSError, ValueError):
                continue
    return ids


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    for name in ("claim", "pending", "getme"):
        parser.add_argument("--" + name, action="store_true")
    args = parser.parse_args()
    if args.claim or args.pending:
        found = ready(ROOT, args.claim)
        print(json.dumps({"claimed": found} if args.claim else {"pending": len(found)}))
    else:
        os.execvp("node", ["node", str(BASE / "app.mjs")] + (["--getme"] if args.getme else []))
