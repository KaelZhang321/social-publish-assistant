# History retirement + publication development handoff

## Outcome and gate

**Working recoverable stage delivered: restricted four-record local retirement over the actual native bridge. Independent specification/quality reviews are still required. No daily Chrome/storage or platform state touched; no actual post published.**

Single-publication implementation is **not complete/enabled**. Existing adapter has no submit action. A concrete bounded design and adversarial acceptance matrix are in `docs/plans/2026-12-22-one-shot-publication-design.md`. This is the explicitly permitted staged scope, not full user acceptance of 《AI初稿快了，谁在加班？》.

## Implementation

- `extension/history-retirement.js`: four exact historical ID+title allowlist; complete state snapshot; explicit `retire_test_history / four_named_xhs_tests` instruction; no arbitrary IDs, paths, JS or storage clear.
- `extension/worker.js`: authenticated `xhs.history.prepare/retire`, 5-minute single-use memory permit; shared worker serial queue; complete state equality before retirement. Not exposed as arbitrary sidepanel mutations.
- `native-host/host.mjs`: prepare saves fresh full state including all four full records/attempts/logs in fixed `<bridge>/history-backups/<uuid>.json`; directory0700/file0600, exclusive creation, fsync, exact byte+permission readback. Full payload removed before CLI response. Host-owned one-use backup proof; client `_host*` fields rejected; retire rechecks file digest/mode. Any stale state requires a new prepare/backup.
- `extension/core.js`: remove four items from working tasks/archives only; independent `retirements[]` retain full original records, delegated authorization, backup receipt, `kind=user-requested-abandonment` and `remoteStatus=remote_status_unknown`. Preserve old form_readback/unknown and reconciliation facts exactly. Retired ID/content still deduplicates, including same XHS text under another personal alias. Different content can enter existing normal workflow after explicit abandonment. Restore in either direction cannot resurrect the IDs; distinct attempts/records fail atomically rather than drop evidence.
- `tools/spa-task.mjs`: formal `request {action,params}` permits the two history actions. Timeout/disconnect conservatively reports possible local mutation, no platform mutation is claimed. Native bridge error reporting aligned.
- Protocol updated; no manifest permissions/CSP/version expansion. No UI arbitrary delete capability or submit stub introduced.

## Tests actually run

1. RED: `node --test tests/history-retirement.test.js` failed with ERR_MODULE_NOT_FOUND before implementation.
2. `npm test`: **99/99 PASS** (includes real editor/media browser probes). `npm run check`: PASS exact permissions/CSP/version/native-host syntax.
3. `TMPDIR=/Users/kael/.hermes/cache/scratch python3 scripts/history_retirement_smoke.py`: **PASS**, actual scratch MV3 worker + authenticated native Unix socket, four synthetic exact-ID fixtures, verified fresh full backup0600/directory0700, forged host proof refused, concurrent annotation makes plan stale with zero removals, fresh prepare retires exact four, original complete records retained, repeat refused, backup restore does not resurrect, content duplicate refused, panel reload persists audit, platformWrites0.
4. `TMPDIR=/Users/kael/.hermes/cache/scratch python3 scripts/agent_fill_smoke.py`: PASS including actual MV3 stop/wake, legacy personal UUID lock, single-image full form readback and repeat refusal. No submit/network.
5. After final retirement-validation tightening: targeted **5/5 PASS**, retirement MV3 smoke PASS again, `git diff --check` PASS.

Browser accommodation: scratch manifest only pregrants the same optional creator host; production JS copied unchanged. HTTPS fixtures fulfilled locally, other HTTPS blocked. No interactive production permission prompt, toolbar sidepanel or real platform compatibility claimed.

## Review focus / remaining limits

- Parent must arrange independent specification PASS then quality APPROVED; this implementer has not self-certified review approval.
- Retirement audit is persisted independently inside the queue object and survives export/restore; full original text remains privately retained by design, not securely erased. Raw chrome.storage.clear by an OS user is outside app enforcement.
- Four-record scope is intentionally one-time and refuses missing/title-changed/conflicted/receipted tasks. Existing archived reconciliation.attested=true facts do not become false; no assertion they are three effective current locks.
- Backup native messages still have Chrome's ~1MB host message ceiling; exceptionally large full queues can fail closed before backup. No chunked backup export in this stage. Partial private file may remain after IO failure, but retire never proceeds without verified proof.
- Full tombstone audit is included in backup, not added to current history UI/redacted summary; adding a read-only audit UI is a follow-up, not a generic deletion control.
- The user still has seen no verified new publication. Next work is implementation/review of the designed actual submit path, production extension reload/version readback, authorized four-record cleanup with fresh backup, first official content import/preview/fill/one-shot ordinary interaction, then exact remote ID/full content/media verification. Closed-shadow-only publish controls must stop without forged events or retired bridge fallback.

## Files changed in this development stage

New: `extension/history-retirement.js`, `tests/history-retirement.test.js`, `scripts/history_retirement_smoke.py`, `docs/plans/2026-12-22-history-retirement-publish.md`, `docs/plans/2026-12-22-one-shot-publication-design.md`, this report.

Modified existing dirty files (preserved prior work): `extension/core.js`, `extension/worker.js`, `extension/native-bridge.js`, `native-host/host.mjs`, `tools/spa-task.mjs`, `docs/protocol/agent-protocol-v1.md`. No commits, pushes, websites, other platforms or cron operations.
