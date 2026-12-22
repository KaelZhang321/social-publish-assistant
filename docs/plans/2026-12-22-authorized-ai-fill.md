# Authorized AI single-image fill Implementation Plan

> **For Hermes:** Use subagent-driven-development skill to implement this plan task-by-task.

**Goal:** Add an explicit delegated, audited single-XHS-draft import → preview → one-shot fill path without publishing or bypassing personal-account attestation.

**Architecture:** Keep the existing authenticated user-only native host and fixed isolated-world DOM adapter. Add separate `xhs.media.put`, `xhs.draft.import`, `xhs.draft.preview`, `xhs.draft.fill` actions, never generic task/import/confirm or arbitrary JS. Stage one bounded image in worker memory through sub-900KB chunks (Chrome native host messages have a 1MB limit); validate bytes, signature, decode, dimensions and digest before importing. Freeze task/profile/media/tab/URL in existing previewSnapshot and route execution through existing guided fill and persistent attempt/unknown locks. Serialize native requests on the same worker tail as sidepanel requests.

**Tech Stack:** MV3 modules, native messaging, Node built-in test runner, Python Playwright fixture tests. No dependencies or permissions added.

---

### Task 1: Regression contract (TDD)
- Create `tests/agent-fill.test.js`: fail first for absent `extension/agent-fill.js`.
- Cover restricted schemas, bounded ordered chunks, media decode/signature/size mismatch, delegated authorization exact scope, existing profiles only, single-XHS-only package, immutable previews, changed account/media/version/tab rejection, consumed permits, unknown no retry.
- Run `node --test tests/agent-fill.test.js`; expected FAIL before implementation.

### Task 2: Minimal restricted controller
- Create `extension/agent-fill.js` exporting action names and factory; inject existing dispatch/handle/session and image decoder so core contract is independently testable.
- Image memory expires after 10 minutes, one image at a time, 5MiB decoded maximum; bytes never persisted. No local paths accepted. Decode once import and compare canonical enriched image metadata against package before mutation. Require explicit `authorization` with `intent=fill_only`, `scope=single_xhs_draft`, and nonempty user instruction; persist its source as delegated-local-caller, not human attestation.
- Import exactly one new task against already-user-attested same-session profile. Duplicate/archived content remains rejected by existing reducer; no edit or overwrite.
- Preview returns complete private task/profile/media/target only to authenticated local caller; no secrets or global account export. Fill requires exact returned preview + authorization ID; consume capability before execution, call guided fill, return form observation only. Unknown requires manual reconciliation; no retry.

### Task 3: Integration and audit
- Modify `extension/worker.js`: register fixed actions and same-tail serialization, preserve all existing forbidden generic actions. Read failure state before reporting possibleWrite; never mark timeouts safe to retry.
- Modify `native-host/host.mjs`: same action allowlist; reject duplicate pending request IDs; sensitive actions timeout/disconnect reports possibleWrite conservatively, no automatic retry.
- Add CLI support using a JSON request file with fixed action allowlist, no host filesystem access; normal local CLI input-file reading only.
- Update `scripts/package.py` allowlists for module and docs; no permissions/CSP change, no install/reload of daily Chrome.

### Task 4: Verification and handoff
- Run full `npm test`, `npm run check`, fixture smoke with all remote requests blocked, and `npm run package`.
- Update `docs/protocol/agent-protocol-v1.md`, `skills/social-publish-assistant/SKILL.md`, README with fields, trust boundary, private preview, existing personal declaration requirement, no submit/delete, unknown retry ban.
- Report exact paths/results and fixture limitations to parent for independent spec then quality review. No commit/push, real-browser reload/fill or platform publication in this task.
