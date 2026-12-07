# Performance B — paced local HTTP workload and larger media (2026-11-29)

Status: **PASS for bounded, paced local read workload only**. Baseline 10d02e522f1e6a3aa1d4ebfcab1093ccec08c6ab. No application runtime, frontend, dependency, original DB, VPS, provider, firewall or DNS change.

## Workload and isolation

Independent Node server and client processes, actual Express routes, disposable WiredTiger MongoDB with 256 MiB cache, IPv4 loopback only. Synthetic dataset: 600 published products (12 base products plus 588 same-owner/store variants), three suppliers/stores, three offers, 12 synthetic JPEG files generated from random pixel buffers (800–1200 px, quality 78), sizes 391051–879938 bytes, total 7043410 bytes. Images represent a larger-byte stress fixture, not a representative photo corpus. Existing saveImage, ownership, visibility, full media verification and rate limits retained. Only base products visually indexed; no background worker started. No original database or preview load, no external providers.

Ten warmup calls excluded. Two paced 30-second stages at 4 and 8 offered requests/s, with max allowed in-flight 8 and 700 MiB host free RAM guard. Mix: 40% images, 20% catalog (pages 1–30), 20% lexical USB search, 10% details, 10% offers. Every measured response must be HTTP 200 and semantically correct. Every image response checked for exact size, JPEG type and SHA-256 equality. Timeout 8 seconds. Host CPU/free RAM sampled about once per second; Node RSS/heap and cumulative CPU sampled via child IPC; Mongo serverStatus captured before and after, outside timed stages.

## Results

| Offered requests/s | Duration ms | Successful | Median ms | P95 ms | Max ms | Max observed in-flight |
|---:|---:|---:|---:|---:|---:|---:|
| 4 | 30013 | 120/120 | 19.5 | 46.8 | 73.7 | 1 |
| 8 | 30025 | 240/240 | 16.3 | 44.1 | 99.9 | 1 |

Total 360/360 measured requests, zero HTTP/content/hash assertion failures, 87795765 response-body bytes (~87.8 MB decimal). 144 verified images. Both rate stages completed at requested pace; maximum observed launch lag 16/20 ms. P95 per route at 4/8 requests/s: catalog 48.9/42.9 ms; search 36.8/32.4; detail 19.8/17.2; image 49.6/56.2; offers 27.4/19.6. Differences between stages are not evidence of a speedup under load. The observed in-flight count was only one because requests completed before the next launch; this is a paced read-rate test, not a concurrent saturation or multi-user capacity test.

Host minimum sampled free memory 1392 MiB (guard 700 MiB, never triggered). Maximum sampled host CPU busy within paced stages 20.9%/28.5%; host includes other processes. Node maximum sampled RSS 273/132 MiB, heap 107/60 MiB during respective stages; these are samples, not absolute peaks or leak proof. Mongo resident memory 121 -> 123 MiB; current connections 23 -> 24; WiredTiger cache bytes 1875307 -> 2035285 of 268435456 configured; query counter 62 -> 1178. Snapshot counters include monitoring and non-measured operations. No inserts, updates or deletes recorded between Mongo snapshots. Fixture exited 0, benchmark exited 0. Nonfatal Node localstorage-file warning. Raw evidence and scripts retained outside Git. Owner preview remains separately verified ready.

## Limits and next gate

No agreed production SLA; PASS denotes correct bounded workload and no guard trigger. Only one 60-second paced experiment, warmed local HTTP, shared Windows host, small synthetic catalog/store cardinality, repeated images, no realistic internet latency/TLS/browser rendering, writes, external worker, large media corpus or long-duration leak/soak coverage. No extrapolation to real user capacity. Next: Performance C — design and execute a bounded concurrent mixed commercial workload in an independent environment with explicit resource limits and no bypass of rate limits. Native Linux qualification and representative sustained concurrent workload remain open. Use available free resources first; seek owner approval before any paid infrastructure.
