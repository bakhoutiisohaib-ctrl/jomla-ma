# Gate 6C F4 - voice search scoped local acceptance

Baseline c1d68ad; branch feat/v49-ui-integration. Independent of the open video gate. Implements the V4.9 voice-search gap through the existing public search field, without changing the catalog API.

## Implementation and privacy

Explicit user action opens a dialog; a separate action starts browser SpeechRecognition (including prefixed implementation), after disclosure that the browser may use an external recognition service. No audio upload to Jomla. AR/FR/EN UI; ar-MA, fr-MA, en-US recognition locale requests. Text fallback, 120-character bound, 20-second session limit, permission/error handling, late callback fence, cancellation on close/unmount/pagehide/hidden document and route/language/session change. Final transcript is editable; Use text fills the existing query without executing search. Normal search submission is still required. The browser may not support the requested recognition locale. No provider credentials or dependency changes.

## Evidence

- Targeted frontend: 21/21, four suites (VoiceSearchControl 8/8, VisualSearchJourneys, StructuredSearchJourneys, MarketHome); exit 0. Existing React act warnings observed in the targeted run, not failed assertions.
- Strict CI production build: exit 0, main.a654518c.js / main.642159b4.css.
- Actual Headless Chrome 158, 390x844 and 1280x800, real local Express and disposable MongoMemoryServer jomla_f4. Browser recognition API intentionally injected with synthetic events; no microphone or external recognition service invoked.
- Initial browser run failed because test tried to click a control above the viewport after search scrolled to results. Corrected only the test helper to scroll target into view. Full rerun exit 0, 5/5, one explicit POST /api/ai-search with exact edited query and HTTP 200, zero uncaught runtime exceptions; captured views had no horizontal overflow and mobile microphone trigger >=44px.
- Sanitized [browser results](evidence/v49-gate6c-f4-20261128/browser-results.json). Raw lab scripts/screenshots stay local.

## Disposition

PASS scoped local implementation and UI/API acceptance with simulated speech events. Physical microphone, actual external speech recognition, support across devices and accuracy in Moroccan Arabic remain OPEN. Not production acceptance or full regression. F2 video live Linux acceptance remains independently blocked; F3 Google/phone OTP remains open. No original database, VPS, DNS, dependency, or deployment changes.
