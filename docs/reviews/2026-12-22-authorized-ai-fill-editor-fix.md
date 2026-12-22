# 2026-12-22 受限 AI 填表：Q2 编辑器连续性修复

## 状态

**Q2 已修复、自验通过，待独立质量复审；不放行真实首篇填表。** 原 Q1 媒体保护保持通过。没有日常 Chrome reload、真实页面上传/填表/发布、真实 storage 清理/改写或 commit/push；没有编辑网站或商店文件。所有浏览器测试使用 scratch profile 和合成 fixture，平台请求本地 fulfill/abort。

## 先失败、后通过

修复前原样运行独立探针：

```sh
TMPDIR=/Users/kael/.hermes/cache/scratch python3 /Users/kael/.hermes/cache/scratch/spa-rereview-focus-mv3.py
```

真实输出 `FOCUS_DRAFT_OVERWRITTEN_WITH_SUCCESS`，`nativeOk:true`、`attemptResult:form_readback`、`status:handed_off`，正文已被替换为合成授权稿。该探针退出 0 表示成功复现缺陷，不表示门禁通过。

修复后重新执行原独立综合探针 `spa-quality-rereview-adversarial.py`：12 场景 `unexpected:[]`；`focus-existing-draft` 返回 `ok:false`、无 verification，正文仍是“用户在焦点回调恢复的旧稿”。原 scratch MV3 复现器的断言专门期待漏洞成功，因此新增正式 `scripts/editor_mv3_smoke.py` 断言相反的安全行为，不篡改原独立探针。

正式 MV3/native socket 修复后实测：

```json
{"result":"PASS","focusDraft":"preserved","nativeOk":false,"attemptResult":"unknown","status":"submission_unknown"}
```

实际重新读取 scratch queue 确认 unknown；再次填入拒绝，侧栏重载后任务原样保留，真实 CDP stopWorker/list 唤醒后跨个人别名 import 仍拒绝且 attempt 不变。

## 最小实现

生产代码只修改 `extension/xhs-dom.js`，不修改 worker、授权、锁或媒体算法。

- text 阶段首个 await 前固定标题和正文**两个节点引用与各自精确初始文本**，不只固定当前正在写的字段；每个现有异步返回守卫追加文本/节点检查，防止空节点等内容替换逃过校验。
- expected 仅随本次确定写入推进：初始空白串 → 本次标题且正文原串 → 本次标题及正文。绝不用字符数相同或 trim 后为空批准变化。
- 两种字段均在 focus 前后检查；选区选择前后、原生 setter 前后、每个 input/change 同步回调后、execCommand 前后、回退前后、最终 await 前后与 snapshot 前复验完整状态。input 检查失败时不再派发 change 或写下一字段。
- execCommand 返回 false 时必须保留精确写前状态才允许回退；回退用离线 fragment 一次 replaceChildren，避免逐段清空/追加现场。返回 true 时严格核对本次目标内容和另一个字段/节点，不以成功返回值替代读回。
- 保留纯空白初稿原有允许策略，但开始后纯空白变化也拒绝。真实 Chromium 的 contenteditable.innerText 会折叠纯空白，故纯空白时保留 textContent 证据；非空正文仍使用原 innerText 换行语义。
- 任意守卫失败立即退出，不清空、不回滚旧稿、不继续字段。沿用 worker 已有持久化 attempt → unknown 路径，不返回 form_readback。
- 原 File 字节/引用、控件、媒体像素、身份、风险与精确 URL 守卫完整保留。

## 回归结果

| 命令/证据 | 实际结果 |
|---|---|
| `npm test` | **94 passed / 0 failed**，新 editor 18 与原 media 21 均在套件内真实运行 |
| `npm run check` | syntax、权限 exact allowlist、CSP、版本/native host 全通过 |
| `npm run package` | 两个 0.5.0 ZIP 生成并验证；extension ZIP 内 xhs-dom.js 与源码逐字节相同 |
| `git diff --check` | 通过 |
| `python3 scripts/editor_continuity_smoke.py` | **18 场景 PASS**，独立再执行 |
| `python3 scripts/media_continuity_smoke.py` | 原 **21 场景 PASS**，独立再执行 |
| `python3 scripts/agent_fill_smoke.py` | 真隔离 MV3/native 正常全文单图成功，首次 preview 冻结及 worker 重启跨别名锁仍通过 |
| `python3 scripts/editor_mv3_smoke.py` | 旧稿不覆盖、native false、持久 unknown、重试拒绝、侧栏及 worker 重启保留通过 |
| `python3 scripts/native_bridge_smoke.py` | 真实 native host/CLI/MCP 桥 PASS、零 HTTPS |
| 原独立 `spa-quality-rereview-adversarial.py` | 12 场景，unexpected 空 |
| 原独立 `spa-quality-worker-probe.mjs` | 5 passed / 0 failed |
| `python3 scripts/xhs_quality_probe.py` | 18 场景全部 pass:true |
| `python3 scripts/xhs_media_probe.py` | 8 场景全部 pass:true |

18 个新增场景包括正常与纯空白旧稿、title/body focus 恢复旧稿/改另一字段、title/body input/change 改稿、focus/input 换同内容编辑器节点、decode 等待期间换节点/改空白、最终等待换已填标题节点、合法回退、失败编辑命令恢复旧稿后禁止回退。正常与回退均验证本次合法已填标题兼容，拒绝场景验证停止后续 change，旧稿逐字保留。

测试初次执行发现新 editor harness 复用了媒体模式名，意外触发媒体换图钩子；已将复用缩小为媒体构造/upload，独立注入 editor 钩子后重跑。纯空白场景同时揭示 innerText 折叠现象，修复后 18 场景及全量回归均重新通过；未放宽任何场景预期。

## 复验命令

```sh
cd /Users/kael/WorkSpaces/kael/04-其他项目/social-publish-assistant
export TMPDIR=/Users/kael/.hermes/cache/scratch
export CHROME_BIN='/Users/kael/.hermes/cache/scratch/social-assistant-browsers/chromium-1223/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
npm test && npm run check && npm run package && git diff --check
python3 scripts/editor_continuity_smoke.py
python3 scripts/media_continuity_smoke.py
python3 scripts/agent_fill_smoke.py
python3 scripts/editor_mv3_smoke.py
python3 scripts/native_bridge_smoke.py
python3 /Users/kael/.hermes/cache/scratch/spa-quality-rereview-adversarial.py
node /Users/kael/.hermes/cache/scratch/spa-quality-worker-probe.mjs
```

持久证据：scratch 下 `spa-editor-tests.log`、`spa-editor-18.log`、`spa-editor-media21.log`、`spa-editor-independent.json`。其他上述命令结果已在本次工具输出中实际检查。

## 文件与验收边界

- 修改：`extension/xhs-dom.js`（叠加在既有未提交 Q1/AI-fill 工作上，不覆盖其变更）。
- 新增：`scripts/editor_continuity_smoke.py`、`scripts/editor_mv3_smoke.py`、`tests/editor-continuity.test.js`、本报告。
- 重建：既有 ignored dist 两个 ZIP；未发布。
- 默认 profile 的 xiaohongshu-automation skill 补记阶段 expected/双节点与空白文本陷阱；没有改其他 profile。

真实 MV3 测试只在 scratch manifest 预授予生产相同 creator optional host，生产 JS 与源码一致；不证明实际可选权限弹窗、工具栏侧栏或真实平台 DOM。独立质量复审尚未执行，本报告不构成批准。**下一步交独立复审，不进行日常重载、真实填表/发布或真实存储改动。**
