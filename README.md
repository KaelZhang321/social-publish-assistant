# Social Publish Assistant v0.6.0

English | [简体中文](README.zh-CN.md)

A Chrome MV3 side panel with zero npm dependencies. Four views: Pending, New draft, History, and Settings. **Never auto-submits, never connects to platform APIs, and never reads cookies or passwords.**

v0.6.0 adds an **explicitly delegated, audited single-Xiaohongshu-draft fill path** for local AI tools such as Orca and OpenCode: chunked single-image transfer, real decoding, frozen full preview, one-time fill capability, delegated-source audit, and byte/editor continuity guards across upload → text. The default AI mode remains read-only/proposal; generic task write endpoints and MCP mutations stay closed, no new permissions or CSP changes were added, and the local schema remains v4. The Obsidian Gold workbench, read-only adapter health checks, receipt pre-checks, conflict audit, archive summaries, and read-only/proposal MCP wrapper from v0.5.0 remain. On 2026-12-21, real Chrome in Xiaohongshu Creator Center completed single-image upload, title/body fill, and form readback (no publish click); the new delegated path has passed isolated MV3/native-socket fixtures and independent spec/quality reviews, but real-account delegated fill and publishing are still unverified. See the [protocol](docs/protocol/agent-protocol-v1.md), [Skill](skills/social-publish-assistant/SKILL.md), [plan](docs/plans/2026-12-22-authorized-ai-fill.md), and [test evidence](docs/TEST-RESULTS.md).

## Screenshots

Landing page (English default, Chinese available): [English](https://kaelzhang321.github.io/social-publish-assistant/) · [中文](https://kaelzhang321.github.io/social-publish-assistant/zh.html)

<table>
<tr>
<td><img src="store/screenshots/en/01-pending-workbench.png" alt="Pending workbench: obsidian-gold interface, task queue and manual handoff card" width="100%"></td>
</tr>
<tr>
<td width="50%"><img src="store/screenshots/en/02-history-records.png" alt="History: manual receipts, filters and evidence status" width="100%"></td>
<td width="50%"><img src="store/screenshots/en/03-health-bridge.png" alt="Settings: read-only adapter health check and local bridge" width="100%"></td>
</tr>
</table>

> These are 1280×800 composites of the real v0.6.0 extension side panel; they contain no real accounts or credentials.

## Capabilities and evidence

| Platform / path | v0.6.0 capabilities | Tested scope / status |
| --- | --- | --- |
| Xiaohongshu (side panel) | Local account UUID, user confirmation, single-image fill on a blank standard image-text page, full form readback, management-page observation by exact title + ID + explicit status; read-only adapter health check; task card shows target nickname, image preview, and progress steps | Isolated Chrome fixtures and a 2026-12-21 real-Chrome fill/readback test (no publish click), **experimental** |
| Xiaohongshu (delegated local AI) | Four fixed actions: `xhs.media.put`, `xhs.draft.import`, `xhs.draft.preview`, `xhs.draft.fill`; explicit per-draft authorization record, existing user-declared profile only, frozen preview bound to exact tab/URL/snapshot/media, single-use fill permit, persistent attempt/unknown locks | Isolated MV3 → native host → authenticated Unix socket → fixed adapter fixtures (upload, full readback, duplicate/stale/unknown rejections); **no real-account delegated fill or publish accepted yet** |
| X | Conservative weighted 280 budget, copy, manual entry, manual receipt, live receipt pre-check | Local flow tested; no API / no auto-submit |
| Weibo | Local 2000-character budget, copy, manual entry, manual receipt | Local rules tested; no auto-submit |
| WeChat Official Account | Required title, copy, manual entry, manual receipt | Local rules tested; no private-script integration |
| Substack | Required title, copy, manual entry, manual receipt, default draft intent | Local rules tested; no broadcast / API |
| Local AI default | Proposal/read-only bridge (`ping`, `capabilities`, `task.package.propose`, `task.package.list`, `result.summary`) plus five MCP read-only/proposal tools | Native bridge end-to-end and MCP stdio smoke pass |

Xiaohongshu accepts only one PNG/JPEG image ≤5 MiB; MIME signature, real decoding, and dimensions are validated (longest side ≤20000, ≤40 megapixels). Title ≤20 and body ≤1000 UTF-16 units. The upload stage creates and persists a media baseline (file fingerprint + 64×64 preview pixel fingerprint + SHA-256 bytes + exact URL/bound identity); the text stage pins the exact `File` objects and rechecks the authorized byte digest and controls at every asynchronous and synchronous boundary. Text write guards pin both title/body nodes and exact stage text, rejecting a draft restored during focus/input callbacks. Any change stops later writes and keeps the task unknown, with no retry. No multi-image, video, long-form article, old-draft update, automatic mode switching, auto-login, or submit.

Evidence is tracked separately: execution / platform status / full-text check / public visibility. Form readback does not prove publishing; management-page observation does not prove full body text or public visibility. Manual receipts are always marked `user_recorded_not_remotely_verified`.

## New in v0.6.0

- **Explicitly delegated single-draft Xiaohongshu fill**: local callers invoke four fixed actions via `node tools/spa-task.mjs request /absolute/path/request.json`: `xhs.media.put` (ordered base64 chunks; one image, ≤5 MiB, worker-memory only, 10-minute lifetime), `xhs.draft.import` (single Xiaohongshu task + matching image), `xhs.draft.preview` (read-only exact creator editor check with private full preview), and `xhs.draft.fill` (one-time fill and form observation only). Generic `task.import/confirm/fill`, submit, delete, receipts, restore, archive, and settings remain forbidden.
- **Delegation audit and scope binding**: authorization must be exactly `{intent:"fill_only", scope:"single_xhs_draft", userInstruction}` and is recorded as `authenticated_local_caller_delegation`, not as human attestation or a user click. Only an existing same-session user-declared profile/stable-ID profile can be used; the AI cannot create a personal declaration. The first successful preview freezes the snapshot and exact tabId/URL; changing tab/URL/revision/media/profile is rejected without overwriting the original preview. One memory permit is consumed per fill; unknown/manual-reconciliation locks never retry.
- **Media and editor continuity guards**: SHA-256 + immutable `File` references across upload → text; every await/guard rechecks account, exact URL, risk, controls, File bytes, and allowed text state. Both editor nodes and exact stage text are pinned before writes, so synchronous focus/input handlers restoring an old draft produce `submission_unknown`, not `form_readback`.
- **Native/CLI hardening**: native requests and side-panel commands share one worker tail queue; duplicate pending request IDs are rejected; stateful transport failures conservatively report `possibleWrite`; host/CLI errors carry fixed codes and next steps. The bridge bundle includes the updated protocol and Skill.
- **Audited test-history retirement (CLI only)**: `xhs.history.prepare` / `xhs.history.retire` can move only four exact named local Xiaohongshu test sessions out of the working queue/archive after the native host saves and reads back a fresh private full backup (directory `0700`, file `0600`). Complete original records, delegated authorization, backup receipt and `remote_status_unknown` remain in independent `retirements[]` audit records; there is no generic delete UI, no claim about remote status, and restore cannot resurrect them. This is one-time maintenance for those IDs, not a publishing feature.
- **Validation**: 99 Node tests pass, including 21 real-browser media-continuity scenarios and 18 editor-continuity scenarios; `agent_fill_smoke.py`, `history_retirement_smoke.py` and `native_bridge_smoke.py` pass on scratch Chrome MV3 → native host → authenticated socket fixtures; `npm run check` and package allowlist checks pass. No new Chrome permissions, CSP changes, network access, or storage schema changes.

### v0.5.0 baseline

v0.5.0 delivered the default **Obsidian Gold** workbench with persisted light mode, read-only adapter health checks, 12 unified error codes, live receipt pre-check, pre-restore preflight, archive summary JSON/CSV export, standalone conflict audit package, account alias ordering/removal, read-only/proposal MCP stdio wrapper, and Chrome Web Store materials. See [v0.5 PRD](docs/prd/iteration-v0.5.md) and [v0.4 PRD](docs/prd/iteration-v0.4.md).

## Install and daily use

1. Chrome 116+ → `chrome://extensions` → Developer mode → Load unpacked → select `extension/`; or run `npm run package` and extract `dist/social-publish-assistant-0.6.0.zip` (15 allow-listed files; the source ZIP is not a CRX) and load it.
2. To upgrade, keep the original load path, click Reload on the extension card, close and reopen the side panel, and confirm **0.6.0**; local schema remains v4, and v1/v3 atomically migrate on first read/write while keeping `migrationBackupV1` / `migrationBackupV3`.
3. **Keep the old XHS Bridge disabled but do not uninstall it, and do not run the old CLI.** Only remove it manually after the new extension independently completes real-device form filling, user publishing, exact-ID readback, and required workflow coverage with user consent.
4. Settings → Connect Xiaohongshu: only the user's click requests `https://creator.xiaohongshu.com/*`; existing permission is not re-requested. Log in manually and open a blank standard image-text page first; auto-select the only safe page, or explicitly choose among multiple safe pages; old content, old images, update / unknown-parameter pages refuse writes.
5. Confirm the current nickname; an optional Chinese alias may be entered; an internal UUID is generated automatically. A personal confirmation is not platform verification; a visible stable ID enables strict binding without automatic downgrade. Alias order can be adjusted; configurations referenced by tasks or archives cannot be deleted.
6. New draft → choose a frequent account → select image → inspect and preview → verify account, title, full body, and image on one screen → **Confirm and fill (fill only, no publish)**.
7. After filling, open Creator Center, review formatting manually, and publish yourself. Open the target account's management page and click "I have acted — check result (read-only once)"; without a unique exact title, 24-character ID, and explicit status, the result stays unknown and is not re-sent. After checking by exact ID, save a manual receipt.

Each post rechecks the exact tab / URL / revision / nickname and stable ID or user declaration; after a browser restart the login context is unknown and the account must be re-confirmed. If permission is denied or revoked, manual copy remains available.

## Restore, archive, and backup

- Persist the unique execution attempt before any side effect; a per-account lock is serialized by a single worker. Repeated clicks, multiple windows, worker interruptions, or repeated AI calls cannot start a second potentially writing execution; local locks do not constrain external tools or manual concurrent writes.
- Failures explicitly reported by the adapter as "no side effects" can be rechecked; errors after upload, timeouts, or unconfirmable injection results are treated as unknown and are not re-uploaded. Errors separate "what happened / could a write have occurred / what can be done now".
- Restore conflicts are isolated as `submission_unknown` and keep both records; one-click three choices: confirm unpublished and restore draft (fixed declaration + ≥10-character basis), record as published with manual receipt (fixed declaration + valid HTTPS link), or archive as evidence without sending again.
- Completed tasks with manual receipts can be archived; queue limit 100, archive 500, pending proposals 5, per-task logs 500; no automatic post deletion or automatic record cleanup.
- Before restore, a read-only preflight summary is shown; actual restore merges by ID, existing unknown/published locks are not overwritten by drafts, and conflicts keep both sides of evidence; backup format `format=social-publish-backup, version=1, state.version=4`.
- Archive summary JSON/CSV excludes body text; conflict audits include full records from both sides, private drafts, and receipt links — keep them local only.
- Test mode allows only a single-platform single test task and pauses after a fill result or unknown; the user handles the test post before explicitly resuming.
- Image bytes exist only in side-panel/worker memory and execution messages, never persisted; re-select the image after refresh/restart. Delegated media expires from worker memory after 10 minutes or worker restart.

## Local AI bridge (Orca / OpenCode / MCP)

```sh
python3 scripts/install_native_host.py        # write Chrome Native Messaging manifest and local launcher
# Reload the 0.6.0 extension at chrome://extensions, open the side panel once, and confirm "Local bridge connected" in Settings
node tools/spa-task.mjs ping
node tools/spa-task.mjs capabilities
node tools/spa-task.mjs build drafts.json --out package.json --tool opencode
node tools/spa-task.mjs validate package.json
node tools/spa-task.mjs propose package.json  # text-only task package → pending proposal
node tools/spa-task.mjs proposals
node tools/spa-task.mjs summary
```

Default mode stays proposal/read-only. Only when the user explicitly authorizes the current Xiaohongshu draft and image, a local caller may use the four fixed actions through `node tools/spa-task.mjs request /absolute/path/request.json`:

- `xhs.media.put` — ordered base64 chunks, one PNG/JPEG ≤5 MiB, staged in worker memory.
- `xhs.draft.import` — one Xiaohongshu task package + matching `mediaId` + explicit `authorization`.
- `xhs.draft.preview` — read-only inspect of the exact Creator Center editor; returns the private full preview and media for review.
- `xhs.draft.fill` — pass the exact preview back; one-use permit, fill only, returns form observation with `intent=filled_not_published`.

The required `authorization` is `{intent:"fill_only", scope:"single_xhs_draft", userInstruction:"..."}`. The profile must already be declared by the user in the side panel; existing locks are never cleared. A lost/expired permit or unknown result must not be retried, and a changed tab/URL/media/revision is rejected. The response preview contains private draft text and bound identity — keep it local. See the [protocol](docs/protocol/agent-protocol-v1.md) and [SKILL.md](skills/social-publish-assistant/SKILL.md) for exact schemas, limits, and evidence rules.

MCP client configuration (stdio, zero dependencies):

```json
{
  "mcpServers": {
    "social-publish-assistant": {
      "command": "node",
      "args": ["/absolute/path/to/social-publish-assistant/tools/spa-mcp.mjs"]
    }
  }
}
```

MCP tools: `spa_capabilities`, `spa_list_proposals`, `spa_read_summary`, `spa_validate_package`, `spa_propose_package`. Read-only/proposal only; no import draft, confirm, fill, receipt, restore, archive, or conflict handling; image task packages return `IMAGES_REQUIRE_PANEL_IMPORT`, and the user selects the JSON and image together in Pending → Import task package. `spa-task.mjs` and `spa-mcp.mjs` support `SPA_BRIDGE_DIR` to override the runtime directory (default `~/Library/Application Support/social-publish-assistant/bridge`, etc.).

- Full action allow-list, error codes, tokens, and troubleshooting: [protocol](docs/protocol/agent-protocol-v1.md); operating rules for AI tools: [SKILL.md](skills/social-publish-assistant/SKILL.md).
- Packages: `dist/social-publish-assistant-0.6.0.zip` (15 extension files, loadable/uploadable); `dist/social-publish-assistant-0.6.0-bridge.zip` (local bridge components + install notes; extract and point `--extension-id` at the loaded extension ID).
- Chrome Web Store submission materials: [store/listing.md](store/listing.md); submission and final review are performed by the user, and Google's actual rules govern.

## Permissions and privacy

`manifest.permissions` is exactly `storage / sidePanel / clipboardWrite / scripting / nativeMessaging`, with optional `https://creator.xiaohongshu.com/*`; no `host_permissions`, `content_scripts`, `externally_connectable`, or `web_accessible_resources`; CSP `script-src 'self'; object-src 'none'; connect-src 'none'`. Fixed DOM functions run only in the top-level isolated world with inspect / fill / readback / health allow-lists; health is zero-write. No cookies, passwords, debugger, webRequest, arbitrary code execution interfaces, anti-detection, platform APIs, external messaging, or global monitoring. Observation is bounded to the currently open page and triggered only by a side-panel user action, or by an explicitly authorized local caller using fixed `xhs.draft.preview` / `xhs.draft.fill` actions against an existing user-declared account; no continuous polling or all-account scanning.

`chrome.storage.local` is not an encrypted vault. Backups, full result packages, archive summaries, conflict audits, and delegated previews contain private drafts, accounts, or receipt links — store them locally. Redacted diagnostics and result packages contain no body text, identity, URL, or image by default. New draft JSON max 512000 bytes; restore max 5MB. See [privacy policy](docs/privacy.html).

## Verification

```sh
export TMPDIR=/your/scratch
export CHROME_BIN='/path/to/chrome-for-testing'   # required by real-browser tests (they fail, not skip, if missing)
export PATH="/path/with/playwright/python/bin:$PATH"   # python3 must import playwright
npm test
npm run check
npm run package
# Browser smokes; all HTTPS blocked
python3 scripts/browser_smoke.py
python3 scripts/xhs_browser_smoke.py
python3 scripts/v04_browser_smoke.py
python3 scripts/v05_browser_smoke.py
python3 scripts/agent_fill_smoke.py
# Native bridge end-to-end (run install_native_host.py first)
python3 scripts/native_bridge_smoke.py
```

Node 18+, Python 3; tests/smokes also require Python Playwright and Chrome for Testing. v0.6.0 passes Node regression (**99 tests**), `npm run check`, the v0.3/v0.4/v0.5 browser smokes, the delegated `agent_fill_smoke.py` and `history_retirement_smoke.py` fixtures, and the native bridge end-to-end smoke (including MCP stdio). Real-browser suites include 21 media-continuity scenarios and 18 editor-continuity scenarios. On 2026-12-21, real Chrome in Xiaohongshu Creator Center completed single-image upload, title/body fill, and form readback (no publish click); the X real manual-handoff test is in progress. XHS smoke pre-grants the original single-domain optional host only in the scratch copy with JS unchanged; the native permission prompt, desktop-toolbar side panel, and real-account delegated fill still require user acceptance.

## Not yet implemented (honest boundaries)

- Real-account/on-device acceptance of the delegated Xiaohongshu fill path is not complete; neither it nor the side panel supports automatic submit, video, multi-image, long-form, or old-draft update.
- Native adapters for more platforms, cloud sync/team collaboration, local image persistence, auto-submit, and platform APIs are out of scope for this iteration and require separate privacy and risk assessment.
- Chrome Web Store listing depends on actual rules and review results; `docs/privacy.html` is deployed to GitHub Pages and the privacy policy URL is in `store/listing.md`; no store submission has been executed.
- Original MIT; [references and licenses](docs/REFERENCES.md).