# Social Publish Assistant v0.5.0

English | [简体中文](README.zh-CN.md)

A Chrome MV3 side panel with zero npm dependencies. Four views: Pending, New draft, History, and Settings. **Never auto-submits, never connects to platform APIs, and never reads cookies or passwords.**

> **Unreleased development addendum (pending independent review and on-device acceptance):** adds an explicitly delegated, single-post Xiaohongshu import → full preview → one-time fill flow, including chunked single-image transfer, real decoding, task/account/media digest/tab/URL binding, and delegation-source audit. Call four allow-listed `xhs.*` actions via `spa-task.mjs request request.json`; generic task write endpoints remain disabled and MCP remains read-only/proposal. The older "AI can only propose / images only via side panel" notes below do not apply to this explicitly authorized channel. It still cannot publish or delete, run arbitrary JS, or read arbitrary paths; first-time personal account declaration remains user-only. See the [protocol](docs/protocol/agent-protocol-v1.md) and [Skill](skills/social-publish-assistant/SKILL.md). It has not touched the daily Chrome profile, filled a real draft, or published. Version remains 0.5.0; probe `capabilities.actions` before use.

v0.5.0 completes the P1 items left from the v0.4 PRD and reworks visuals and collaboration interfaces: a default **Obsidian Gold** dark workbench (switches to light and persists); read-only adapter health checks, a unified error-code table, live receipt pre-check, pre-restore preflight summary, archive summary JSON/CSV export, conflict audit package, account alias reordering/removal, read-only/proposal MCP stdio wrapper, and Chrome Web Store listing materials. On 2026-12-21, real Chrome filled a single image, title, and body and read the form back in Xiaohongshu Creator Center (publish was not clicked); lazy-loading, post-upload control disappearance/duplication, ProseMirror writes, and unknown-task archive unlocking issues found on the real device were fixed. See [v0.4 PRD](docs/prd/iteration-v0.4.md), [v0.5 PRD](docs/prd/iteration-v0.5.md), [agent-protocol-v1](docs/protocol/agent-protocol-v1.md), and [test evidence](docs/TEST-RESULTS.md).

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

> These are 1280×800 composites of the real v0.5.0 extension side panel; they contain no real accounts or credentials.

## Capabilities and evidence

| Platform | v0.5.0 capabilities | Tested scope / status |
| --- | --- | --- |
| Xiaohongshu | Local account UUID, user confirmation, single-image fill on a blank standard image-text page, full form readback, management-page observation by exact title + ID + explicit status; read-only adapter health check; task card shows target nickname, image preview, and progress steps | Tested in isolated Chrome fixtures; real Chrome tested single-image upload, title/body fill, and form readback (no publish click), **experimental** |
| X | Conservative weighted 280 budget, copy, manual entry, manual receipt, live receipt pre-check | Local flow tested; no API / no auto-submit |
| Weibo | Local 2000-character budget, copy, manual entry, manual receipt | Local rules tested; no auto-submit |
| WeChat Official Account | Required title, copy, manual entry, manual receipt | Local rules tested; no private-script integration |
| Substack | Required title, copy, manual entry, manual receipt, default draft intent | Local rules tested; no broadcast / API |

Xiaohongshu accepts only one PNG/JPEG image ≤5 MiB; MIME signature, real decoding, and dimensions are validated (longest side ≤20000, ≤40 megapixels). Title ≤20 and body ≤1000 UTF-16 units. The upload stage creates and persists a media baseline (file fingerprint + 64×64 preview pixel fingerprint, together with exact URL and bound identity), rechecked across the "upload → fill copy" stages; any change between stages halts later writes and keeps the task unknown, with no retry. No multi-image, video, long-form article, old-draft update, automatic mode switching, auto-login, or submit.

Evidence is tracked separately: execution / platform status / full-text check / public visibility. Form readback does not prove publishing; management-page observation does not prove full body text or public visibility. Manual receipts are always marked `user_recorded_not_remotely_verified`.

## New in v0.5.0

- **Obsidian Gold UI rework**: default obsidian + champagne-gold visual system (serif Songti headings, dark glass cards, gold-gradient primary actions, status accent lines, dashed-gold upload target, group color dots); top-right toggle switches to light and persists in `localStorage['spa-theme']`. All functional selectors, keyboard focus, incremental rendering, and 320px support are preserved.
- **Read-only adapter health check**: Settings → "Check current page" read-only inspects open Xiaohongshu Creator Center tabs and returns page type, login/risk prompts, selector hit counts, binding requirements, visible account identity, and `adapterVersion: xhs-dom-2`; it never clicks, types, or uploads. Unauthorized returns `PERMISSION_REQUIRED`; no matching tab returns `UNSUPPORTED_PAGE`.
- **Unified error-code table**: `ERROR_CODES` has 12 fixed entries (`PERMISSION_REQUIRED / LOGIN_REQUIRED / RISK_PROMPT / UNSUPPORTED_PAGE / PAGE_NOT_EMPTY / MEDIA_BASELINE_CHANGED / PAGE_CHANGED / UNKNOWN_KEEP_LOCK / RECEIPT_INVALID / RESTORE_CONFLICT / PRECHECK_FAILED / RESULT_UNKNOWN`); shared by diagnostics, result packages, native bridge `capabilities`, and UI.
- **Live receipt pre-check**: typing a receipt link in a Xiaohongshu task card immediately shows format/domain/account match results (`previewReceipt`) as read-only validation; it neither persists nor changes task status. Full validation still runs on save.
- **Pre-restore preflight summary**: after selecting a backup file, a read-only preflight card shows new tasks, new archives, unchanged items, isolated conflicts, preserved local drafts, new accounts, capacity, and conflict warnings; "Cancel" writes nothing, and only "Confirm restore" executes.
- **Archive summary export**: History exports JSON and CSV (UTF-8 BOM), including status, account, title, receipt link, verification flags, tags, notes, and conflict counts, but excluding body text; CSV prefixes cells starting with `= + - @` with a single quote to prevent spreadsheet formula injection.
- **Standalone conflict audit package**: exports original records from both sides for conflicts in the active queue and archive, with receipts, attempts, logs, and resolution results, including full private drafts and links, with a second confirmation before export.
- **Account alias ordering/removal**: Settings supports move up/down, re-confirm, and delete; accounts still referenced by any task or archive cannot be deleted and show the reference count so history stays intact.
- **MCP stdio wrapper**: new zero-dependency `tools/spa-mcp.mjs` exposes `spa_capabilities / spa_list_proposals / spa_read_summary / spa_validate_package / spa_propose_package`; read-only/proposal only, forwarded to the existing restricted native bridge; image packages return `IMAGES_REQUIRE_PANEL_IMPORT`.
- **Local AI bridge enhancements**: `ping` returns `extensionVersion: 0.5.0` and host name; `capabilities` additionally returns `adapterVersion: xhs-dom-2` and `errorCodes`; runtime errors return a fixed `code` and next-step advice; supports the `SPA_BRIDGE_DIR` environment variable to override the runtime directory (for isolated tests; default unchanged).
- **Chrome Web Store materials**: `store/icon-128.png`, three 1280×800 composites of real UI, `store/listing.md` (listing copy, single purpose, permission justifications, remote-code declaration, privacy practices, review notes, update mechanism, submission checklist); 16/32/48/128 brand icons added to the extension.

### Carried over from v0.4

- **Task package v1 and images**: "Import task package" in the side panel accepts one JSON plus a same-named PNG/JPEG; `images` accepts at most one `{name}` entry, and the panel fills `digest/type/width/height/size` before atomic import; unknown fields, status injection, oversized payloads, unmatched accounts, or missing images reject the whole package; image bytes are never persisted, included in result packages, or sent to the bridge.
- **AI pending task packages**: bridge-submitted proposals appear at the top of Pending and enter the queue only after the user clicks "Import as draft"; deduplicated per task, maximum 5.
- **One-click restore conflict resolution**: side-by-side records with three choices (confirm unpublished and restore draft / record as published with manual receipt / archive as evidence), requiring a checked declaration plus basis or a valid HTTPS receipt link; both original records are retained in audit fields.
- **History**: platform/status/keyword/date filters, default 30-item pagination; notes and tags do not affect status or sendability.
- **Result packages and diagnostics**: redacted result package (default; no title/body/account/link/notes/internal IDs), full result package (requires confirmation), redacted diagnostics; native bridge `result.summary` is always redacted.

## Install and daily use

1. Chrome 116+ → `chrome://extensions` → Developer mode → Load unpacked → select `extension/`; or run `npm run package` and extract `dist/social-publish-assistant-0.5.0.zip` (13 allow-listed files; the source ZIP is not a CRX) and load it.
2. To upgrade, keep the original load path, click Reload on the extension card, close and reopen the side panel, and confirm **0.5.0**; local schema remains v4, and v1/v3 atomically migrate on first read/write while keeping `migrationBackupV1` / `migrationBackupV3`.
3. **Keep the old XHS Bridge disabled but do not uninstall it, and do not run the old CLI.** Only remove it manually after the new extension independently completes real-device form filling, user publishing, exact-ID readback, and required workflow coverage with user consent.
4. Settings → Connect Xiaohongshu: only the user's click requests `https://creator.xiaohongshu.com/*`; existing permission is not re-requested. Log in manually and open a blank standard image-text page first; auto-select the only safe page, or explicitly choose among multiple safe pages; old content, old images, update / unknown-parameter pages refuse writes.
5. Confirm the current nickname; an optional Chinese alias may be entered; an internal UUID is generated automatically. A personal confirmation is not platform verification; a visible stable ID enables strict binding without automatic downgrade. Alias order can be adjusted; configurations referenced by tasks or archives cannot be deleted.
6. New draft → choose a frequent account → select image → inspect and preview → verify account, title, full body, and image on one screen → **Confirm and fill (fill only, no publish)**.
7. After filling, open Creator Center, review formatting manually, and publish yourself. Open the target account's management page and click "I have acted — check result (read-only once)"; without a unique exact title, 24-character ID, and explicit status, the result stays unknown and is not re-sent. After checking by exact ID, save a manual receipt.

Each post rechecks the exact tab / URL / revision / nickname and stable ID or user declaration; after a browser restart the login context is unknown and the account must be re-confirmed. If permission is denied or revoked, manual copy remains available.

## Restore, archive, and backup

- Persist the unique execution attempt before any side effect; a per-account lock is serialized by a single worker. Repeated clicks, multiple windows, or worker interruptions cannot start a second potentially writing execution; local locks do not constrain external tools or manual concurrent writes.
- Failures explicitly reported by the adapter as "no side effects" can be rechecked; errors after upload, timeouts, or unconfirmable injection results are treated as unknown and are not re-uploaded. Errors separate "what happened / could a write have occurred / what can be done now".
- Restore conflicts are isolated as `submission_unknown` and keep both records; one-click three choices: confirm unpublished and restore draft (fixed declaration + ≥10-character basis), record as published with manual receipt (fixed declaration + valid HTTPS link), or archive as evidence without sending again.
- Completed tasks with manual receipts can be archived; queue limit 100, archive 500, pending proposals 5, per-task logs 500; no automatic post deletion or automatic record cleanup.
- Before restore, a read-only preflight summary is shown; actual restore merges by ID, existing unknown/published locks are not overwritten by drafts, and conflicts keep both sides of evidence; backup format `format=social-publish-backup, version=1, state.version=4`.
- Archive summary JSON/CSV excludes body text; conflict audits include full records from both sides, private drafts, and receipt links — keep them local only.
- Test mode allows only a single-platform single test task and pauses after a fill result or unknown; the user handles the test post before explicitly resuming.
- Image bytes exist only in the side panel's memory and execution messages, never persisted; re-select the image after refresh/restart.

## Local AI bridge (Orca / OpenCode / MCP)

```sh
python3 scripts/install_native_host.py        # write Chrome Native Messaging manifest and local launcher
# Reload the 0.5.0 extension at chrome://extensions, open the side panel once, and confirm "Local bridge connected" in Settings
node tools/spa-task.mjs ping
node tools/spa-task.mjs capabilities
node tools/spa-task.mjs build drafts.json --out package.json --tool opencode
node tools/spa-task.mjs validate package.json
node tools/spa-task.mjs propose package.json  # text-only task package → pending proposal
node tools/spa-task.mjs proposals
node tools/spa-task.mjs summary
```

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

MCP tools: `spa_capabilities`, `spa_list_proposals`, `spa_read_summary`, `spa_validate_package`, `spa_propose_package`. Read-only/proposal; no import draft, confirm, fill, receipt, restore, archive, or conflict handling; image task packages return `IMAGES_REQUIRE_PANEL_IMPORT`, and the user selects the JSON and image together in Pending → Import task package. `spa-task.mjs` and `spa-mcp.mjs` support `SPA_BRIDGE_DIR` to override the runtime directory (default `~/Library/Application Support/social-publish-assistant/bridge`, etc.).

- Full action allow-list, error codes, tokens, and troubleshooting: [protocol](docs/protocol/agent-protocol-v1.md); operating rules for AI tools: [SKILL.md](skills/social-publish-assistant/SKILL.md).
- Packages: `dist/social-publish-assistant-0.5.0.zip` (13 extension files, loadable/uploadable); `dist/social-publish-assistant-0.5.0-bridge.zip` (local bridge components + install notes; extract and point `--extension-id` at the loaded extension ID).
- Chrome Web Store submission materials: [store/listing.md](store/listing.md); submission and final review are performed by the user, and Google's actual rules govern.

## Permissions and privacy

`manifest.permissions` is exactly `storage / sidePanel / clipboardWrite / scripting / nativeMessaging`, with optional `https://creator.xiaohongshu.com/*`; no `host_permissions`, `content_scripts`, `externally_connectable`, or `web_accessible_resources`; CSP `script-src 'self'; object-src 'none'; connect-src 'none'`. Fixed DOM functions run only in the top-level isolated world with inspect / fill / readback / health allow-lists; health is zero-write. No cookies, passwords, debugger, webRequest, arbitrary code execution interfaces, anti-detection, platform APIs, external messaging, or global monitoring. Observation is user-triggered only, performing a bounded check of currently open pages per request, with no continuous polling or all-account scanning.

`chrome.storage.local` is not an encrypted vault. Backups, full result packages, archive summaries, and conflict audits contain private drafts, accounts, or receipt links — store them locally. Redacted diagnostics and result packages contain no body text, identity, URL, or image by default. New draft JSON max 512000 bytes; restore max 5MB. See [privacy policy](docs/privacy.html).

## Verification

```sh
npm test
npm run check
npm run package
# Requires Python Playwright and Chrome for Testing; all HTTPS blocked
TMPDIR=/your/scratch CHROME_BIN='/path/to/chrome-for-testing' python3 scripts/browser_smoke.py
TMPDIR=/your/scratch CHROME_BIN='/path/to/chrome-for-testing' python3 scripts/xhs_browser_smoke.py
TMPDIR=/your/scratch CHROME_BIN='/path/to/chrome-for-testing' python3 scripts/v04_browser_smoke.py
TMPDIR=/your/scratch CHROME_BIN='/path/to/chrome-for-testing' python3 scripts/v05_browser_smoke.py
# Native bridge end-to-end (run install_native_host.py first)
TMPDIR=/your/scratch CHROME_BIN='/path/to/chrome-for-testing' python3 scripts/native_bridge_smoke.py
```

Node 18+, Python 3; smoke also requires Python Playwright. v0.5.0 passes Node regression (71 tests), `npm run check`, two v0.3 browser smoke suites, v0.4 browser smoke, v0.5 browser smoke, and native bridge end-to-end smoke (including MCP stdio). On 2026-12-21, real Chrome in Xiaohongshu Creator Center completed single-image upload, title/body fill, and form readback (no publish click); the X real manual-handoff test is in progress. XHS smoke pre-grants the original single-domain optional host only in the scratch copy with JS unchanged; the native permission prompt and desktop-toolbar side panel still require user acceptance.

## Not yet implemented (honest boundaries)

- Real-device upload/fill/publish acceptance on Xiaohongshu is not complete; no automatic submit, video, multi-image, long-form, or old-draft update.
- Native adapters for more platforms, cloud sync/team collaboration, local image persistence, auto-submit, and platform APIs are out of scope for this iteration and require separate privacy and risk assessment.
- Chrome Web Store listing depends on actual rules and review results; `docs/privacy.html` is deployed to GitHub Pages and the privacy policy URL is in `store/listing.md`; no store submission has been executed.
- Original MIT; [references and licenses](docs/REFERENCES.md).