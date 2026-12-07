# UI-LOCK.0 — public visual inventory, 2026-12-02

## Verified scope

- Application source checkpoint: da97ee8b2ddcc17fb83160ed39ae1be5b1a42353 (documentation-only changes since 34bd639); existing frontend build index SHA-256 0a005fe882f80ce8de71493d63ef26b2046bb3bec85b64396bf0e179b04671cc.
- Original reference: immutable V4.9 archive and HTML per V49_UI_LOCK.md.
- Old owner preview on 5055 was still served by a November 29 process. Fresh isolated synthetic preview on 127.0.0.1:5057 used current backend and the December 2 frontend build; reference on 127.0.0.1:8765. No real database, external authentication or production access.
- 13/13 expected HTTP outcomes passed, including catalog (12 products, 3 stores, 3 opportunities), public product detail and image 200, missing routes/uploads rejected, external methods disabled. The previous detail/image failures did not recur on the distinct port; this is not proof of their exact root cause or full security regression.
- Same Windows Chrome/CDP, AR RTL, desktop 1440x1000 and 390x844, 360x800, 320x720 responsive viewport. Six public states: home, product detail, stores, opportunities, empty cart, login. 24 paired states, 48 unique screenshots, zero captured JavaScript exceptions. No whole-document horizontal overflow in this sample. Original capture incorrectly waited for an h1 on the store directory; all four store pairs captured successfully after correcting the selector to the real h2. Reference review-only controls hidden in the browser, no original file edits.
- Private evidence at C:/JomlaLocal/v49-ui-lock0-20261202: ready.json, inventory and inventory-stores (scripts, JSON metrics, screenshots), desktop contact sheet. Raw evidence and prototype excluded from public Git.

## Measured drift (CSS pixels)

| Width | First card Y reference / app | First card W reference / app | First card H reference / app | Header H reference / app |
|---|---:|---:|---:|---:|
| 1440 | 903 / 1251 (+348) | 239 / 238 | 332 / 363 | 79 / 81 |
| 390 | 1054 / 1257 (+203) | 172 / 167 | 264 / 291 | 111 / 123 |
| 360 | 1098 / 1257 (+159) | 157 / 152 | 249 / 274 | 111 / 123 |
| 320 | 1119 / 1353 (+234) | 137 / 132 | 229 / 267 | 107 / 123 |

Desktop manual contact-sheet review (home/detail/login): reference products begin within first 1000px viewport; current market adds a separate category row and trust controls, pushing product cards below. Header search/actions, source grouping, category rail, card density and hero CTA layout differ. Detail reference uses compact horizontal tier choices, gallery/thumbs and compact bottom action bar; app uses a larger stacked price table and different layout. Login reference uses a light background, centered card and small supplier entry beneath; app uses dark scene and separate supplier panel. Prototype provider buttons are simulated and must not be enabled just to match visuals. Opportunities and empty cart have additional heading/panel/filter layout differences; desktop main title Y reference/app 93/210 for opportunities, 93/187 for cart.

## Acceptance limits and next actions

Public inventory completed for these six top-level states only. Datasets differ, so measurements establish observed drift but are not normalized pixel-parity thresholds. Mobile captures use responsive CSS viewport, not physical-phone tests or prototype device-frame mode. Current app animations have not been equivalently normalized. Authenticated buyer/supplier, detail sub-states, store detail, populated cart, menus/modals, search/filter interactions, registration, recovery, FR/EN and remaining states need paired capture. No mock ratings/trust, no security relaxation, no runtime edits.

Status: UI-LOCK.0 OPEN — public inventory recorded; complete screen/state inventory and fixture normalization still pending. Visual parity FAIL for observed unapproved drift; remaining evidence BLOCKED/OPEN, not PASS. UI-LOCK.1 not started. This is a non-acceptance documentation checkpoint, not a phase closure.
