# E3A — paced sustained mixed workload — 2026-11-30

Status: **PASS scoped 179-second native single-IP soak; E3 overall OPEN.**
Source a4363e5a3cdb5bf08bba57360502227690781689 exported into fresh disposable iximiuz Ubuntu 24.04 workspaces; kernel 6.12.119, 4 CPU, 10018 MiB RAM. Reused pinned D2 Node 24.22.1 and MongoDB 8.0.38; backend lockfile matched, no backend .env. Actual API child and isolated MongoDB, synthetic fixtures only. No production/owner preview or V4.9 changes.

## Initial failure, diagnosis, correction

First attempted 1920 requests (120 commercial journeys, 720 browse calls) over ~180 seconds from one loopback IP. The existing global rate limiter is 1000 non-media requests per IP per 15 minutes and media is separately budgeted. The harness incorrectly exceeded that budget; it stopped on HTTP 429 at a revision request, process exit 1 (97.54 seconds wall time). Independent HTTP log readback: 612 nonmedia 200, 316 nonmedia 201, 72 expected nonmedia 403, 120 media 200 and 12 nonmedia 429. Exactly 1000 nonmedia requests were admitted. No application or protection change. Owned processes absent after failure.

Corrected only the workload harness: new --soak mode has 8 trade lanes and 4 browsing lanes, 6 journeys per trade lane at 30-second intervals, 180 browse reads per browsing lane at one-second intervals, 1000 products. 1200 requests total, 960 counted non-media requests, 240 media requests. Explicit single-IP budget guard; added 30-second latency windows and progress sampling. Tested Git blob d62b4bf0a26d9bee5fe85dfb9aaa699a8c5fd4a6. Syntax check passed.

## Final measured results

| Metric | Result |
|---|---:|
| Workload duration | 179.024 s |
| Expected HTTP outcomes | 1200/1200 |
| Concurrent requests peak observed | 12 |
| Global P95 | 62.7 ms |
| Products | 1000 |
| Completed RFQ journeys | 48 |
| Offers | 96 |
| Threads | 48 |
| Notifications | 240 |
| Media exact-byte/hash checks | 240 |
| Expected privacy denials | 48 |
| Unexpected 429/5xx | 0 |
| API RSS initial / peak / last | 274 / 297 / 281 MiB |
| API heap observed range | 51–111 MiB |
| Minimum sampled free RAM | 8911 MiB |
| Mean sampled host CPU busy during workload | 2.41% |
| Mongo resident before / after | 203 / 231 MiB |
| Mongo connections before / after | 35 / 37 |

Six 30-second windows, 200 requests each; P95 values 91.2, 64.6, 62.6, 57.2, 60.3, 56.9 ms. Direct DB checks confirmed buyer/supplier identities, agreement hashes, amounts, completed journals, superseded/accepted offers, unique message and decision, correct recipient notifications and exact counts. Final HTTP readback independently matched: nonmedia 200=720, nonmedia 201=192, nonmedia 403=48, media 200=240. 179 API and 179 workload host samples. Exit 0, graceful API shutdown. Updated harness smoke regression 32/32 expected requests, 2 journeys, P95 58.2 ms, exit 0. Independent process scan found all owned initial, final and smoke API/Mongo processes absent.

## Boundary

Three-minute paced single-IP synthetic load only; lower request intensity than D2, not a direct performance improvement comparison. No 24-hour soak, production concurrency/capacity, external latency, production sizing or proof of no memory leak. E3B resource trends and extended testing, E3C fault recovery and E3D integrated acceptance remain open. Raw results and test logs retained in isolated lab. No real data or credentials committed. No production deployment.
