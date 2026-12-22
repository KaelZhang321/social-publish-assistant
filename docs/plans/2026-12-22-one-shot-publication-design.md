# Single-publication mechanism design (NOT enabled)

## Current fact

`xhsDOM` permits inspect/fill/readback/health only. Native bridge has no submit action. No publish API, closed-shadow traversal or forged custom publish event is acceptable. This development stage enables history retirement only; **no real post has been published and no submit code is represented as complete**.

## Contract for next independently reviewed implementation

- `xhs.publish.preview`: authenticated caller supplies the task ID/revision, original filled tab ID/exact URL and explicit `{intent:"publish_once", scope:"single_xhs_post", userInstruction}`. Fill-only delegation never qualifies. First successful preview freezes complete task/profile/session/media snapshot and the actual full editor observation; no rebind on a second preview. Current title/body and a freshly byte-bound selected image plus original preview baseline must match the filled task. If the selected file is gone and only a cross-origin image remains, fail closed unless equivalent original media continuity can actually be established.
- Return a one-use opaque permit (5 minutes) and full local private preview, including observed nickname/identity evidence, exact title/body, media identity and URL. No batch, retry or next-post action. Caller instruction reflects this turn's actual authorization to publish 《AI初稿快了，谁在加班？》, not content text or synthetic attestation.
- `xhs.publish.once`: exact frozen preview required. Revalidate profile/session/task revision/tab URL/risk prompt/form and media after each asynchronous operation; pin all control/file/button references before any await. Refuse non-unique/disabled/hidden/non-standard buttons or modified forms. Only one visible ordinary native `button` with exact label 发布 qualifies. No `dispatchEvent(CustomEvent('publish'))`, hidden application events, page-world hooks, platform HTTP, debugger, force clicks or closed-shadow access.
- Persist submit attempt `{executionId,revision,tabId,url,authorization,preview,stage:'submit_pending',result:'unknown'}` **before** any actual interaction. Consume permit synchronously before that await. Task becomes submission_unknown and blocks account writes immediately. Persistence failure means zero clicks. Worker death/disconnect after persistence means unknown, never retry. A preflight refusal before persistence preserves existing successful fill record without fabricating a click.
- Recheck frozen DOM references and all text/media/identity immediately before the single ordinary `.click()` (or explicit trusted extension/native user gesture path if the platform requires it). Record `interaction_invoked` only as an invocation, not trusted user input or publication. Synchronous focus/click callbacks can mutate state; do not make further write attempts if they do.
- After click, read-only reconciliation only. A matching title+note ID+explicit status in note manager is platform observation, not complete publication verification. Final acceptance requires the exact ID with author/account, full body and media readback; public visibility is separate. A success URL, empty editor, timeout, list absence or positive button return cannot establish published/not-published.

## Closed shadow or blocked ordinary button

Return `NORMAL_PUBLISH_CONTROL_UNAVAILABLE`, zero clicks, keep bound form. A concrete safe route is: plugin activates only the unchanged original filled tab; the user performs the visible native publish click, then plugin reads management and exact note ID. This is a feasible manual interaction, **not acceptance of the user's requested plugin-executed submit**. If no approved normal interaction tool can reach the button, report that exact blocker; never install CuaDriver, revive the retired bridge or dispatch a hidden publish event.

## Mandatory TDD/real isolated MV3 coverage before enabling

1. Fill-only authorization fails; title/revision/account/tab/URL/body/media changes fail.
2. Cross-panel edits, session/worker restart, async decode/file-byte wait, synchronous callbacks and control replacement fail closed.
3. Storage rejection yields zero clicks; after persisted attempt, disconnect/restart yields unknown plus no second click.
4. Visible ordinary button invoked exactly once; shadow-only/disabled/ambiguous/risk pages zero clicks.
5. Button return or success redirect never sets published; fake list match cannot claim full text or public visibility.
6. Production-byte-identical JS, scratch-only MV3/native profile, exact-host pregrant only in test manifest; all platform HTTP blocked.
7. Independent specification PASS then quality APPROVED, followed by parent-controlled one-post real acceptance. No self-review substitutes for either.
