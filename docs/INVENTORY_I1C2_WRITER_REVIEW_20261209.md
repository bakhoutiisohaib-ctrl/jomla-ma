# Inventory writer review and staff invitation guard

Date 2026-12-09. Baseline `d2b649d29b045d18cb21e5c933675ed8d3c960f1` on `feat/v49-ui-integration`. Reopened the original V4.9 archive and its direct HTML entry. SHA-256 matched `5125a431b05c4e975e221991cb1cda69682b22c713f85a18b78c126e1a4db7b9` and `927901518b55674939608ca9b08802eff0a1f169da3012ba716d1c33f21cf903`. This is a backend change with no UI screen in scope.

## Writers identified in source

| Entry point | Relevant write |
| --- | --- |
| Internal inventory repository | Stock heads, ledger events, reservation authorizations and the inventory registry. No server startup or route constructs this repository. |
| Inventory access and membership gate | Staff grant and membership admissions. Membership changes through the owner update route already check for no admissions. |
| Staff invitation and acceptance routes | Renewal updates the existing membership. Acceptance previously assigned an empty admission array while reopening membership access. |
| Deployment and operator entry points | Both managed roles use the narrowly scoped app identity. The role can still insert, update and remove across the approved application database. A process using those credentials outside the services can write directly. Index, restore and administrator accounts must also be reviewed for effective privileges. |

The staff invitation routes now guard their conditional writes on the membership document itself. An unresolved admission array blocks either change regardless of whether the records carry a runtime generation. Acceptance opens the gate and retains the admission field as found. Renewal checks the current membership version and status, and the API response keeps the admission and gate fields private. An older invitation with the field absent remains supported. The MongoDB single-document update is the boundary that combines checking the array and changing the membership.

## Verification

- Windows isolated MongoDB regression passed 54/54 in one run across `security.test.js`, `journey.test.js`, and `inventoryLedgerRepository.test.js`.
- The new HTTP test injects tagged and untagged admissions after the handler has loaded the invitation and before the guarded write. Acceptance and renewal both return 409, the original membership and invite token hash remain intact, and no completed acceptance is recorded. A second test verifies the legacy absent-field case, token replacement and normal acceptance.
- Node syntax and Git diff checks passed. No recovery command or inventory route was installed or enabled.

## Target evidence still needed

On the approved prepared host, reconcile installed unit pins with the reviewed release. Build an operator-reviewed inventory of systemd, timer, scheduler, container, manual and remote processes with access to the database. Compare it with MongoDB user and inherited role definitions, plus a read-only observation of active and idle connections. Use redacted counts or controlled identifiers in retained evidence. An empty point-in-time sample by itself cannot exclude a later connection or an already accepted request. The previous [native hold and credential rehearsal](INVENTORY_I1C2_REBOOT_AND_DB_ROLE_20261209.md) used isolated fixture identities and does not attest the target. Inventory remains unmounted until the operating environment and writer inventory are verified.

References for the target review: [MongoDB usersInfo](https://www.mongodb.com/docs/manual/reference/command/usersinfo/) and [MongoDB currentOp aggregation](https://www.mongodb.com/docs/manual/reference/operator/aggregation/currentop/).
