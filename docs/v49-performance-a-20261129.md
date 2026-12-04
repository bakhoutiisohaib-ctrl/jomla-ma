# Performance A — bounded local public HTTP baseline (2026-11-29)

Status: **PASS for the bounded local request/response correctness scope only**. Baseline 4410728bd1b42144e6e902839fdc259529b2b0a2. No runtime change, production activation, provider cost or original database access.

Two independent runs used the actual Express routes and production build wrapper on dynamically allocated IPv4 loopback ports, separate Node client and server processes, fresh disposable WiredTiger MongoDB (0.25 GiB cache), 240 published synthetic products (12 original illustrated demo products plus 228 same-owner/store variants), three suppliers/stores, 12 small shared owned images, three wholesale offers. Visual indexing only for the 12 original products; no worker started in this public read benchmark. No real data or external providers. Existing request limits intact; no rate-limit bypass. Two warmup requests per route per run excluded. Each run issued 100 requests per concurrency level (1,4,8), 20 per route: catalog, USB lexical search, detail, full image response, offers. Validated HTTP 200 and response shape/expected product count or identity/image content type and nonempty size. Client measures wall time to receive full body, not browser rendering. Each request has 8s timeout; 600 MiB sampled free RAM guard. Both runs 300/300; total 600/600 measured requests. Both isolated server processes exited cleanly. Owner preview remained ready.

| Concurrent requests | Run 1 median / P95 ms | Run 2 median / P95 ms | Run 1 / run 2 requests/s |
|---|---:|---:|---:|
| 1 | 7.8 / 10.9 | 8.2 / 11.7 | 129.9 / 120.1 |
| 4 | 18.7 / 36.3 | 14.5 / 27.3 | 197.5 / 253.4 |
| 8 | 27.8 / 82.6 | 33.3 / 108.4 | 220.6 / 183.0 |

P95 at concurrency 8, run 1 / run 2: catalog 45.6/102.1 ms, search 45.5/62.1, detail 31.3/48.9, image 97.2/136.6, offers 22.5/40.5. Maximum 98/140.3 ms. Images most sensitive in both runs. Min sampled free RAM 1238/1197 MiB, guard not triggered. Host Windows i5-8350U, eight logical processors, shared with owner preview. Nonfatal Node localstorage-file warning observed. Raw harness/results retained outside Git; no private credentials or fixture data committed.

These short, warmed loopback bursts (<1 second per level) are not sustained throughput, user concurrency, cold load, browser rendering, network/TLS, realistic image sizes/distribution, large supplier catalog, write transactions, visual/AI search, worker or production capacity acceptance. No extrapolation to 100 or 500 users. Images are small (~15KB mean); 20 measurements per route/level are noisy. No performance threshold was agreed, so PASS denotes completed requests and semantic assertions, not production SLA. No evidence warrants changing media privacy or approved UI. Next: design realistic sustained isolated capacity experiment with reviewed request mix, dataset and resource budgets; seek owner approval before paid infrastructure.
