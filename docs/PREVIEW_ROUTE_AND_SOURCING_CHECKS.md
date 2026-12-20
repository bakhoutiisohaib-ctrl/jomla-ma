# Direct links and sourcing in the isolated preview

20 December 2026 · corrective checkpoint from `c1b52d455b1618bf0dab92279de947050eb542e6`

## Scope

The preview sends the app entry point with no-store for known React paths. Keep [the preview routes](../backend/scripts/previewSupport.js) aligned with [navigation](../frontend/src/navigation.jsx). Valid product, store, supplier and opportunity detail URLs require a 24-digit hex ID. Unknown paths, missing assets and API traffic keep their existing handlers. Authentication and resource visibility remain application decisions.

Before a local preview listens, it provisions and checks the sourcing index on its own loopback MongoMemoryServer. For reusable profiles this follows the synthetic identity checks. A conflicting definition blocks startup without dropping or replacing anything. The production server and the request-time guard remain unchanged.

## Reproduction

Use the isolated [development setup](NEW_MACHINE.md), locked packages, a local test MongoDB binary and synthetic data. From `backend`, run the following after building the frontend.

```sh
npm test -- --runTestsByPath tests/previewSupport.test.js tests/sourcingCreation.test.js tests/sourcing.test.js tests/merchantDurability.test.js tests/preflight.test.js tests/pilotOperations.test.js
```

For the disposable studio, set `JOMLA_PREVIEW_PORT=5058` and run `node scripts/preview-isolated.js`. For the persistent rehearsal run `node scripts/preview-isolated.js --office qa` on 5059 with a new synthetic profile. The studio prefers the local seller build if present. This check used a clean Git export and its new frontend build.

1. Open and reload product, store, directory, cart, opportunities, registration, buyer and favorites URLs. Check the actual page text in addition to the HTTP status. Repeat with a signed-out buyer URL and expect the login page.
2. Submit a sourcing request as a buyer. Replay the same body and idempotency key. Verify one request on the supplier side and the same ID on replay. Repeat after restarting the same synthetic profile.
3. Before an actual release follow the separate [read-only database check](sourcing-s1-index-activation.md). Require the correct target and a ready result. Never use preview results to infer production readiness.

## Results

- Verified the original V4.9 archive and its HTML directly and rendered the reference. Hash prefixes were `5125a431b05c` and `927901518b55`. The home layout, product cards and frontend source stayed unchanged. Visual acceptance remains open.
- Optimized build passed. The six targeted backend suites passed 105/105 tests including 26 new cases. The earlier full suites were not repeated for this checkpoint.
- On both preview modes 11 app URLs returned the actual entry point and four missing routes or assets returned 404. Chromium at 390 × 844 rendered and reloaded eight URLs, 16 page checks with no JavaScript errors. At 320 × 720 a signed-in product link with `?rfq=1&qty=12` opened the quote form with 12 and zero horizontal dialog overflow. A signed-out visit to `/buyer` went to `/login`.
- Both preview modes created a request with 201 and replayed it with 200. The supplier saw one record. Replaying after a 5059 restart returned 200 without duplication. The touch-emulated Arabic buyer form also created a separate 45-piece request, confirmed once in the supplier list.
- Read-only load sample on loopback with a single published product and local database. Cycled through product HTML, product JSON, search and catalog. Checked response content and status. Excluded warm-up. Times include local HTTP and reading each body.

| Workload | Requests | Errors | Median | P95 | Max |
| --- | ---: | ---: | ---: | ---: | ---: |
| 4 concurrent | 120 | 0 | 12 ms | 18 ms | 23 ms |
| 12 concurrent | 120 | 0 | 32 ms | 42 ms | 45 ms |
| 24 concurrent | 120 | 0 | 56 ms | 72 ms | 78 ms |
| 8 requests per second for 60 rounds | 480 | 0 | 18 ms | 27 ms | 36 ms |

This sample does not measure real device rendering, production capacity, write load, image uploads or an external network. Actual proxy and hosting checks, a physical touch and camera journey and production index readiness remain open. No deployment or operational database access.
