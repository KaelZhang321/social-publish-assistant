# 2026-12-22 受限 AI 填表：独立质量复审

## 结论：REQUEST_CHANGES（不放行真实首篇只填不发）

原 Q1 媒体连续性 P1 修复通过本轮独立复测，但发现新的 **Q2 / P1：正文 focus 同步回调恢复旧稿后仍被覆盖，并经真实 MV3/native caller 落成 form_readback 成功**。整体质量门禁尚未通过；不能因媒体修复通过、93 tests 全绿或 fixture PASS 而放行日常 Chrome 重载/真实填表。

本轮只读实现，新增本报告与 scratch 探针/日志。没有修改实现、生产测试、打包产物或真实 storage；没有日常 Chrome reload、真实账号访问/媒体上传/填表/发布或 commit/push。

## Critical Issues (Must Fix)

### Q2 / P1 — focus 后守卫不验证正文仍为空，覆盖同步恢复的用户旧稿并误报成功

**位置：** `extension/xhs-dom.js:207–225`，尤其 `guard()` 的 208 行、`element.focus();guard()` 的 213 行，以及 214–216 行选中全文和 insertText。

- 224 行只在调用正文 `write()` **之前**检查正文为空。
- 正文 `focus()` 会同步运行站点的 focus/focusin 回调（例如编辑器挂载或旧稿恢复）。213 行虽重新执行 guard，但 guard 只检查账号、精确 URL、媒体和元素引用，不核验正文内容仍是允许的空状态。
- 回调将同一 `.tiptap` 的正文恢复为非空旧稿，全部现有 guard 仍通过；随后 selectNodeContents/insertText 覆盖旧稿，最终读回与授权文案一致便返回成功。
- 这不是媒体引用失败，而是非空稿保护在 focus 同步边界不连续；与“不得覆盖已有正文、同步回调后重验允许文本状态”的既定质量要求冲突。

**独立真实浏览器复现：**

`python3 /Users/kael/.hermes/cache/scratch/spa-quality-rereview-adversarial.py`

12 个新场景中，11 个符合预期；`focus-existing-draft` 不符合：在正文 focus 监听器中设置 `body.textContent='用户在焦点回调恢复的旧稿'`，然后正常执行生产原函数。结果：

```json
{"mode":"focus-existing-draft","ok":true,"verification":"form_readback_only_not_submitted","title":"独立媒体复审","body":"独立合成全文","mutations":1}
```

同一探针的 focus-media 正确失败且正文为空，说明 focus 守卫存在、但漏检文本而非探针未触发 focus。

**真实 MV3 + native socket 复现（不是 mock worker）：**

`TMPDIR=/Users/kael/.hermes/cache/scratch python3 /Users/kael/.hermes/cache/scratch/spa-rereview-focus-mv3.py`

该 scratch 派生探针读取原 `scripts/agent_fill_smoke.py`，仅在 fixture 填表前增加上述站点 focus 回调，并增加事件确实触发及实际持久化状态断言；生产 JS 不改。实测：

```json
{"independentFinding":"FOCUS_DRAFT_OVERWRITTEN_WITH_SUCCESS","body":"合成全文\n第二行","attemptResult":"form_readback","status":"handed_off","nativeOk":true}
```

由 `worker.js:166–168` 接受 DOM 成功并落盘；没有走 `169–171` 的 unknown 失败保护。当前不是仅 DOM 返回值误报，而是完整 AI caller 实际持久化为成功。

**修复验收要求：** 对字段写入建立阶段化的允许文本状态，同步 focus 回调之后、选中全文之前、执行编辑命令/回退之前重新核验（正文写前必须仍为空，标题仍为本次已写值）。发现旧稿变化即停止，不覆盖、不回滚用户现场、不继续字段、不返回 readback 成功；上传/标题已有副作用时沿用原 attempt 落 unknown。补正式失败回归并独立复审；不要通过改掉 fixture 的旧稿恢复预期来消除失败。

## 原 Q1 媒体修复：通过本轮复测

1. `xhs-dom.js:136–154` 在首个 await 前固定 File 与 input 引用/状态，未用文件名/大小代替引用证据。
2. `163–174` 对授权 bytes 与固定 File 分别 SHA-256；每次外层 await 后同步 assertPending。digestBytes 自身的 await 到调用方续体之间存在微任务调度，但调用方再次检查引用/页面，旧 digest 不能批准新 File。
3. `205–228` 写字段前、正文 focus 后和最终等待后复查选择、控件和预览；text 内同 bytes 换引用亦拒绝。正文内容检查缺陷单列 Q2，不影响此处媒体守卫通过结论。
4. 原 scratch 六场景全部拒绝；同 name/size/type/lastModified、不同有效 PNG bytes、保留旧预览的场景零标题/正文写入。
5. 正式真实浏览器 21 场景实际 PASS，包含 arrayBuffer/digest 等待换图、账号/URL/风险/旧稿、同步 input 与最终等待媒体变化；调用前同 bytes 重建可重新摘要绑定，调用中重建拒绝，调用前清空/移除兼容分支保留。
6. 新独立探针补测真实 native File getter 跨 decode/digest/写入等读取保持同一引用；bitmap/授权 digest/selected digest 的 queueMicrotask 换引用均失败且零文本写入；替换控件（保留原 File）、同 bytes 调用中重建、运行中移除/清空控件均拒绝；调用前移除及同 bytes 重建允许。没有发现新的媒体绕过。

## 执行结果与整体回归

| 验证 | 本轮真实结果 |
|---|---|
| `npm test` | 93 passed / 0 failed，含真实浏览器媒体子回归 |
| `npm run check` | syntax、exact permission allowlist、CSP、version/native host 通过 |
| `git diff --check` | 通过 |
| 原 scratch `spa-quality-media-probe.py` | 程序化汇总 6 场景全部 text:false；原 Q1 零标题/正文写入 |
| `scripts/media_continuity_smoke.py` | 21 场景 PASS（另独立执行一次，不仅 npm 内执行） |
| 原 scratch `spa-quality-worker-probe.mjs` | 5 passed / 0 failed：begin/storage/权限/并发/重建 unknown |
| `scripts/agent_fill_smoke.py` | 真隔离 MV3 + native socket PASS |
| 新 scratch `spa-quality-rereview-adversarial.py` | 12 场景，11 符合预期；focus-existing-draft 复现 Q2 |
| 新 scratch `spa-rereview-focus-mv3.py` | 成功复现 Q2 经 native caller 返回 ok 并持久化 form_readback |

原规格两个 P1 回归没有退化：实际 MV3 首次 preview(A) 后 preview(B)/改 URL 均拒绝，A 的预览不变且填入前两页零上传；stopWorker/list 唤醒后跨个人别名 import 仍拒绝，原 unknown/attempt 原样保留。复查 agent-fill 的冻结 snapshot、单次消费、worker 持久化 begin→upload baseline→text→result 与 failure unknown 路径；并发仍共用 tail。

## 证据文件

均位于 `/Users/kael/.hermes/cache/scratch/`：

- `spa-rereview-npm-test.log`
- `spa-rereview-original-media.json`
- `spa-rereview-21-media.log`
- `spa-rereview-worker.log`
- `spa-rereview-agent-fill.log`
- `spa-quality-rereview-adversarial.py` / `spa-rereview-adversarial.json`
- `spa-rereview-focus-mv3.py` / `spa-rereview-focus-mv3.log`

新综合探针打印 unexpected 列表而不靠进程退出码表示门禁；本报告按实际逐场景结果判定失败。focus MV3 探针退出 0 表示已成功复现并断言该缺陷，不表示代码可放行。

## 边界与下一步

所有浏览器动作在 scratch Chrome for Testing profile/合成 HTML 内；请求本地 fulfill/abort。MV3 scratch manifest 仅把同一 creator optional host 预授予，生产 JS 原样；不证明真实可选权限弹窗、工具栏/侧栏、真实平台 DOM 或日常安装版验收。真实用户仍在等首篇只填不发，本轮未完成、也未获质量放行；先修 Q2 并完成正式回归和独立复审，再由父任务核对真实未知锁与既有具体授权，不能拿 fixture 成功当真实首篇已填。
