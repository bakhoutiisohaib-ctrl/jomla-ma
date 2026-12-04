"""Dry-run only: plan retention from an already verified backup inventory."""
import datetime as dt
import json
import re
import sys


def plan(rows, now):
    if not isinstance(rows, list) or len(rows) > 10000:
        raise ValueError("invalid inventory")
    if not isinstance(now, dt.datetime) or now.utcoffset() != dt.timedelta(0):
        raise ValueError("UTC clock required")
    parsed = []
    ids = set()
    for row in rows:
        if not isinstance(row, dict) or set(row) != {"id", "completedAt", "verified", "hold"}:
            raise ValueError("invalid record")
        ident = row["id"]
        if not isinstance(ident, str) or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}", ident) or ident in ids:
            raise ValueError("invalid or duplicate id")
        if type(row["verified"]) is not bool or type(row["hold"]) is not bool:
            raise ValueError("invalid flags")
        timestamp = row["completedAt"]
        if not isinstance(timestamp, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", timestamp):
            raise ValueError("invalid timestamp")
        when = dt.datetime.strptime(timestamp, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)
        if when > now:
            raise ValueError("future timestamp")
        ids.add(ident)
        parsed.append((when, ident, row["verified"], row["hold"]))
    ordered = sorted(parsed, key=lambda r: (r[0], r[1]), reverse=True)
    good = [r for r in ordered if r[2]]
    keep = {r[1] for r in good[:2]}
    keep.update(r[1] for r in ordered if r[3] or not r[2])
    for limit, bucket in [(7, lambda t: t.date()), (4, lambda t: t.isocalendar()[:2]), (3, lambda t: (t.year, t.month))]:
        seen = set()
        for when, ident, _, _ in good:
            key = bucket(when)
            if key in seen:
                continue
            if len(seen) == limit:
                break
            seen.add(key)
            keep.add(ident)
    # A candidate is never deletion authorization. Unverified/held backups
    # are preserved for review, and no deletion path exists in this tool.
    candidates = [r[1] for r in ordered if r[1] not in keep] if len(good) >= 2 else []
    return {"mode": "dry-run", "keep": [r[1] for r in ordered if r[1] not in candidates],
            "reviewCandidates": candidates, "verifiedCount": len(good)}


def main():
    try:
        raw = sys.stdin.buffer.read(2 * 1024 * 1024 + 1)
        if len(raw) > 2 * 1024 * 1024:
            raise ValueError("inventory too large")
        print(json.dumps(plan(json.loads(raw), dt.datetime.now(dt.timezone.utc))))
    except (ValueError, TypeError, OverflowError):
        print(json.dumps({"mode": "dry-run", "status": "refused"}))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
