# E3B — native resource-trend acceptance — 2026-11-30

Status: **PASS within the 238-second paced resource-observation scope; E3 overall OPEN.**
Source 31eb14160161ae90787c89202e25eda736b1bf0f, exact export to a fresh disposable iximiuz Ubuntu 24.04 workspace, kernel 6.12.119, 4 CPU, 10018 MiB RAM. Reused pinned D2 Node 24.22.1 and MongoDB 8.0.38. Lockfile hashes matched; backend .env absent. E3A raw result read independently: first/last 30 API RSS sample medians 283/280.5 MiB.

## Test design

Added a bounded --resources mode to the existing performance harness. 1000 synthetic products, eight commercial lanes with six journeys each spaced 40 seconds apart, four browsing lanes with 120 reads each spaced two seconds apart. Total 960 requests (800 non-media, 160 media), below unchanged single-IP quota. Actual API child and isolated Mongo. Sample API RSS, heap, external/array-buffer memory and Linux /proc/self descriptor/socket/thread counts approximately once per second. Mongo serverStatus before, six interval reads, after. No forced garbage collection. Added test-only guards: API RSS 512 MiB, heap 256 MiB, descriptors 256, sockets 128, threads 64; Mongo resident 1024 MiB and connections 100. Require at least 230 workload API samples, eight database samples, upper bounds on late-minus-early lower median growth (64 MiB RSS/heap, 16 descriptors/sockets, 4 threads), Mongo connections delta <=16. These are chosen lab checks, not production SLOs or proof of no leak. Existing smoke and soak configurations retained. Syntax check passed.

## Actual results

960/960 expected HTTP outcomes including 48 mandatory privacy denials, 160 exact media checks, 48 completed RFQs, 96 offers, 48 conversations and 240 notifications. Direct DB verification of agreement hashes, journals, unique messages, recipient notifications and counts passed. Global P95 79.7 ms, observed peak in-flight 12, elapsed 238.030 s, exit 0. Independent HTTP log readback: 560 non-media 200, 192 non-media 201, 48 non-media 403, 160 media 200. No unexpected 429 or 5xx.

238 workload API and 238 host samples. Lower medians compare samples 11–40 with final 30, consistent with harness quantile definition.

| Metric | Min–max | Early median | Late median | Delta |
|---|---:|---:|---:|---:|
| API RSS MiB | 253–290 | 282 | 289 | +7 |
| API heap MiB | 51–114 | 95 | 62 | -33 |
| File descriptors | 53–64 | 54 | 54 | 0 |
| Socket descriptors | 31–42 | 32 | 32 | 0 |
| Threads | 11–11 | 11 | 11 | 0 |
| External MiB | 22–42 | 36 | 26 | -10 |
| Array buffers MiB | 18–39 | 32 | 22 | -10 |

Mongo connections 34 initially, 36 at all subsequent sampled intervals and final readback. Resident memory 203 to 231 MiB, WiredTiger cache 2486733 to 3682715 bytes; observed growth with synthetic writes, not proof of a leak. Host mean sampled CPU busy 1.62%; minimum sampled free RAM 8909 MiB. All predeclared resource guards and trend checks passed. Window P95 is recorded with unequal request counts/route mix, not a directly comparable latency trend.

## Revalidation and preservation

Updated harness smoke regression 32/32 requests, two journeys, P95 44 ms, exit 0. Independent process scans after full and smoke runs found all owned API/Mongo processes absent. Tested Git blob bb555c1b7843cb70c907c15d4390c9e9e0175f80 matched saved code. Raw results and logs retained in disposable lab. Machine-readable measured summary: [evidence](evidence/v49-e3b-20261130/summary.json). Only test harness and documentation/evidence changed; application runtime, V4.9 and production untouched.

## Boundary

Four-minute paced single-IP synthetic run, not an hours/days soak, peak-load or production capacity claim. No proof of absence of memory/resource leaks at longer durations. Database sampling is periodic, not continuous; /proc descriptor count includes enumeration overhead. No real browser, provider or internet latency. E3C native service/database fault recovery next; E3D integrated acceptance remains open.
