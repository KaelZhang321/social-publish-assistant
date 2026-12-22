# 2026-12-22 authorized AI fill — development verification

## Scope

Developer-only change in `/Users/kael/WorkSpaces/kael/04-其他项目/social-publish-assistant`, branch `main`; no commit or push, no daily Chrome reload/fill, no source-draft changes or publication.

Plan: `docs/plans/2026-12-22-authorized-ai-fill.md`.

## Implementation

- Four explicit native actions in `extension/agent-fill.js`: chunked media staging, one-XHS-draft atomic import with delegated authorization audit, exact private preview, single consumed fill capability.
- Reuses existing fixed guided fill, isolated DOM adapter, page/account/version checks, pre-side-effect persistent attempt and upload→text media baseline.
- No new Chrome permissions, generic writes, submit/delete, filesystem reads, arbitrary JS, cookie access or personal-attestation entry point.
- Native and panel operations share worker tail. Host rejects duplicate in-flight request IDs. Host/CLI transport failures conservatively report potential writes for sent stateful actions.
- Task confirmation explicitly records delegated source rather than pretending a human click.
- Native 1MB message limit preserved: ≤700000-character base64 chunks, ≤32 chunks, total decoded≤5MiB, one worker-memory image, 10-minute lifetime. PNG/JPEG signature, production createImageBitmap decode and size/pixel limits checked before import.

## Real execution

TDD first run: `node --test tests/agent-fill.test.js` failed `ERR_MODULE_NOT_FOUND` before module creation. New tests then exercised import authorization, malicious fields/paths, out-of-order chunks, invalid signatures/decode/dimensions, profile/session/media/version changes, expired media, partial-error capability consumption.

- `npm test`: **79 passed, 0 failed** (includes 8 new controller tests).
- `npm run check`: all JS syntax, exact permission allowlist, CSP/version/native-host checks PASS.
- `npm run package`: verified 14-file extension ZIP and 8-file bridge ZIP + install note. Both existing ignored `dist/social-publish-assistant-0.5.0*.zip` rebuilt.
- `scripts/browser_smoke.py`: PASS.
- `scripts/xhs_browser_smoke.py`: PASS, including cross-panel changed account, unknown retry block, global pause and actual fixture image upload.
- `scripts/v04_browser_smoke.py`: PASS.
- `scripts/v05_browser_smoke.py`: PASS.
- `scripts/native_bridge_smoke.py`: PASS, original proposal/redaction/MCP boundaries intact.
- NEW `scripts/agent_fill_smoke.py`: PASS with actual scratch Chrome MV3 → native messaging host → authenticated Unix socket → fixed adapter upload + full form readback; wrong exact URL rejected with zero upload, second fill refused, delegated audit and durable attempt verified.
- `git diff --check`: PASS.

Browser: Chrome for Testing 148, scratch persistent profiles only. Every HTTPS navigation fulfilled from local fixtures or aborted; no platform server requests/submissions. Image smoke uses production decode API. Optional creator host is pregranted **only in scratch manifest** (all production JS byte-identical); native permission dialog, toolbar sidepanel and real-platform compatibility remain unverified. Synthetic personal declaration is not evidence of real-user attestation.

## Handoff / blockers

Independent specification review then code-quality/security review remain required before any daily Chrome reload or real draft fill. Product trust boundary remains same-OS-user token access; authorization.userInstruction is a caller declaration, not cryptographic proof of user intent. No AI first-person identity attestation endpoint exists.

The existing receipt `/Users/kael/xhs-content/receipts/2026-12-22-xhs-first-fill.json` says a previous test task is `handed_off/form_readback` with historical unknown archives. The new implementation deliberately preserves these locks. Parent must inspect/reconcile through the legitimate user path rather than clear them or promise immediate first-post fill. No such state was changed in this development task.

Concurrent unrelated changes appeared during development in `docs/index.html`, `docs/zh.html`, `docs/style.css`, `docs/assets/`, and two `store/screenshots/` PNGs. This developer did not create/edit those files and did not revert or stage them. Review only the explicitly scoped implementation files.
