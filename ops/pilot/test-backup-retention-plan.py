import datetime as dt
import importlib.util
import json
import pathlib
import subprocess
import sys
import unittest

SCRIPT = pathlib.Path(__file__).with_name("backup-retention-plan.py")
spec = importlib.util.spec_from_file_location("retention", SCRIPT)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
NOW = dt.datetime(2026, 11, 30, 18, tzinfo=dt.timezone.utc)


def row(i, days=0, verified=True, hold=False, hour=0):
    when = NOW - dt.timedelta(days=days, hours=hour)
    return dict(id=str(i), completedAt=when.strftime("%Y-%m-%dT%H:%M:%SZ"), verified=verified, hold=hold)


class TestRetention(unittest.TestCase):
    def test_dense_inventory(self):
        rows = [row(i, days=i) for i in range(120)]
        out = m.plan(rows, NOW)
        self.assertEqual(out["mode"], "dry-run")
        self.assertEqual(set(out["keep"]), {"0", "1", "2", "3", "4", "5", "6", "8", "15", "30", "61"})
        self.assertEqual(len(out["reviewCandidates"]), 109)
        self.assertEqual(m.plan(list(reversed(rows)), NOW), out)

    def test_hold_and_unverified(self):
        rows = [row(i, days=i) for i in range(120)] + [row("held", 200, hold=True), row("unknown", 201, verified=False)]
        out = m.plan(rows, NOW)
        self.assertTrue({"held", "unknown"} <= set(out["keep"]))
        self.assertFalse({"held", "unknown"} & set(out["reviewCandidates"]))

    def test_two_verified_minimum(self):
        rows = [row("new"), row("old", 500), row("unknown", 600, False)]
        self.assertEqual(m.plan(rows, NOW)["reviewCandidates"], [])
        self.assertEqual(m.plan([rows[0], rows[2]], NOW)["reviewCandidates"], [])
        self.assertEqual(m.plan([], NOW)["reviewCandidates"], [])

    def test_same_day_keep_last_two(self):
        rows = [row("a", hour=1), row("b", hour=2), row("c", hour=3)]
        self.assertEqual(m.plan(rows, NOW)["keep"], ["a", "b"])
        self.assertEqual(m.plan(rows, NOW)["reviewCandidates"], ["c"])

    def test_refusal(self):
        base = row("a")
        for rows in [[base, base], [dict(base, id="../x")], [dict(base, verified=1)], [dict(base, completedAt="2026-12-01T00:00:00Z")], [dict(base, completedAt="2026-02-30T00:00:00Z")], [dict(base, extra=True)]]:
            with self.subTest(rows=rows):
                with self.assertRaises(ValueError):
                    m.plan(rows, NOW)

    def test_no_mutation(self):
        rows = [row(i, days=i) for i in range(120)]
        before = json.dumps(rows)
        m.plan(rows, NOW)
        self.assertEqual(json.dumps(rows), before)

    def test_cli(self):
        good = subprocess.run([sys.executable, str(SCRIPT)], input='[{"id":"a","completedAt":"2020-01-01T00:00:00Z","verified":true,"hold":false}]', text=True, capture_output=True)
        self.assertEqual(good.returncode, 0)
        self.assertEqual(json.loads(good.stdout)["keep"], ["a"])
        for payload in ['{broken', '[]' + ' ' * (2 * 1024 * 1024)]:
            bad = subprocess.run([sys.executable, str(SCRIPT)], input=payload, text=True, capture_output=True)
            self.assertEqual(bad.returncode, 1)
            self.assertEqual(json.loads(bad.stdout)["status"], "refused")


if __name__ == "__main__":
    unittest.main(verbosity=2)
