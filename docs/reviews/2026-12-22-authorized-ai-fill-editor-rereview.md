# 2026-12-22 受限 AI 填表：Q2 编辑器连续性独立复审

## 结论：APPROVED

**Q2 修复通过独立代码审查与真实隔离 MV3/native caller 复验；原 Q1 媒体保护、首次授权 preview 冻结及跨别名 unknown 锁未发现回归。当前受限 AI 填表实现的本轮质量门禁放行，无 must-fix。** 此结论不代表真实首篇已填、真实发布成功或生产浏览器安装版已验收；没有授权或执行日常 Chrome reload、真实 storage 修改、真实上传/填表/发布。

本轮只读实现；仓库只新增本报告，独立探针与日志写 Hermes scratch。没有修改实现、正式测试或打包产物，没有 commit/push。

## Q2 核验

- `extension/xhs-dom.js:57,152–159`：contenteditable 对非空内容保留 innerText 语义，对折叠成空的纯空白保留 textContent 证据；首个 await 前固定标题和正文两个节点以及各自初始原串。初稿非空仍拒绝，阶段连续性比较不经 trim/normalize，不会因调用期间空白变化而放行。
- `211–234`：完整 guard 同时核验两个节点及阶段 expected、身份、精确 URL、风险与原媒体保护。focus、选择、input/change 回调后均检查；只有本次写入才推进对应 expected，不将另一字段默认为可覆盖。
- `223–230`：失败编辑命令必须先证明写前状态未变才允许 fallback；fragment 在离线构造后一次 replaceChildren，不先清空现场。恢复旧稿或变空白后即拒绝，不以 fallback 再覆盖。成功命令亦须精确读回并核对另一字段。
- `235–240`：标题已填时正文仍保持原基线；最终等待后重新检查节点、文本及媒体才返回 readback。异常不回滚、不清空站点恢复的旧稿。
- `extension/worker.js:156–171`：真实 caller 在副作用前持久化 attempt、在文本阶段前持久化媒体基线；本次独立 MV3 检查证实文本拒绝后落 `submission_unknown` / attempt `unknown`，而非 `form_readback`。

### 独立真实 MV3 旧稿复验

新 scratch 探针 `spa-editor-independent-mv3-rereview.py` 从原 `agent_fill_smoke.py` 的真实 native socket 路径构造，注入与原 Q2 相同的正文 focus 恢复旧稿行为；不修改生产 JS，也不调用修复者的 editor_mv3 包装脚本代替独立断言。实际结果：

```json
{"independentQ2":"PASS","nativeOk":false,"events":{"focus":1,"input":0,"change":0},"draft":"用户在焦点回调恢复的旧稿","persistedResult":"unknown"}
```

断言 focus 确实触发、正文原串保留、没有继续派发正文 input/change、无发布回执且媒体基线/摘要仍保留。再次 fill 拒绝；侧栏 reload 后任务精确不变；实际 CDP stopWorker/list 唤醒后，通过真实 package/agent import 使用另一个个人别名仍拒绝，原 unknown/attempt 原样保留。

### 额外独立文本边界

`spa-editor-independent-boundaries.py` 的 8 场景全部拒绝且原串保留：带首尾空白的非空初稿、零宽字符初稿、focus 恢复 NBSP 包围旧稿、focusin 恢复旧稿、失败编辑命令改为纯空白、失败编辑命令恢复非空旧稿、title input 替换成含旧稿的正文节点、合法 fallback 的 input 回调再恢复旧稿。均不返回 verification。纯空白旧稿初始允许策略未被误报成漏洞；调用期间新空白仍严格拒绝。

## 实际执行结果

所有命令在 `/Users/kael/WorkSpaces/kael/04-其他项目/social-publish-assistant` 执行，设置：

```sh
export TMPDIR=/Users/kael/.hermes/cache/scratch
export CHROME_BIN='/Users/kael/.hermes/cache/scratch/social-assistant-browsers/chromium-1223/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
```

| 命令 | 本轮实际结果 |
|---|---|
| `npm test` | 94 passed / 0 failed / 0 skipped |
| `npm run check` | syntax、exact permission allowlist、CSP、version/native host 全通过 |
| `git diff --check` | 通过 |
| `python3 scripts/editor_continuity_smoke.py` | 18 场景 PASS，独立于 npm 再执行 |
| `python3 scripts/media_continuity_smoke.py` | 21 场景 PASS，独立于 npm 再执行 |
| `python3 /Users/kael/.hermes/cache/scratch/spa-quality-rereview-adversarial.py` | 原独立 12 场景，程序化结果 `unexpected:[]`；原 focus-existing-draft 已拒绝并保留旧稿 |
| `python3 scripts/agent_fill_smoke.py` | 真实隔离 MV3/native 单图全文成功、单次消费、首次 preview 冻结及 worker 重启跨别名锁 PASS |
| `python3 scripts/editor_mv3_smoke.py` | 真实 MV3 旧稿保留、native false、持久 unknown、重试拒绝及重启锁 PASS |
| `node /Users/kael/.hermes/cache/scratch/spa-quality-worker-probe.mjs` | 5 passed / 0 failed，存储失败/持久未知/权限/并发回归通过 |
| `python3 /Users/kael/.hermes/cache/scratch/spa-editor-independent-mv3-rereview.py` | 独立真实 MV3 旧稿保护、零后续正文事件及持久未知 PASS |
| `python3 /Users/kael/.hermes/cache/scratch/spa-editor-independent-boundaries.py` | 8 个额外文本边界全部 PASS |

原 Q1 媒体测试覆盖同 metadata 不同有效 bytes、解码/摘要/读取等待换图、同步字段事件换图、最终等待换图、身份/URL/风险变化；调用中替换引用继续拒绝，调用前同 bytes 重建或上传生命周期清空/移除兼容分支继续通过。原 12 对抗测试中微任务换引用、替换控件及 focus 换媒体仍拒绝。

授权回归实际验证 preview(A) 后 preview(B)/修改精确 URL 均拒绝，原 A preview 不变，两页在授权 fill 前均零上传。真实 MV3 的正常路径及本次实际失败产生的 unknown 路径分别验证重启后的跨个人别名锁，未以改写真实存储解除锁。

## 证据

`/Users/kael/.hermes/cache/scratch/`：

- `spa-editor-rereview-tests.log`
- `spa-editor-rereview-editor18.log`
- `spa-editor-rereview-media21.log`
- `spa-editor-rereview-adversarial12.json`
- `spa-editor-independent-mv3-rereview.py` / `.log`
- `spa-editor-independent-boundaries.py` / `.json`

agent-fill、正式 editor MV3 及 worker 5 tests 输出在本轮工具回执中实际检查。未重打包或另行复验打包产物，不把开发报告中的 package 结果称作本轮执行。

## 验收边界

所有浏览器测试使用 scratch Chrome for Testing profile 与合成 fixture，请求被本地 fulfill/abort，无真实平台写入。MV3 测试仅在 scratch manifest 预授予生产相同 creator optional host，生产 JS 原样；不证明原生可选权限弹窗、工具栏侧栏、真实平台 DOM 或日常已安装版本。实现质量已 APPROVED；后续若进入真实首篇只填不发，仍须由父任务核对精确授权、已安装版本与现有未知任务，不能自动清锁或把本报告当作发布授权。
