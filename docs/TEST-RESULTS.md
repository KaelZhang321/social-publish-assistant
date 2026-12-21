# v0.3.0 实跑结果与剩余门禁

## 最近一次实跑（修复质量复审 Q01 剩余项之后）

- Node：**49 tests / 49 pass / 0 fail**（原 24 项回归 + 9 项模型/迁移/恢复/媒体/归档 + 9 项 S01–S06 回归 + 4 项 Q02 回归 + 3 项上传媒体基线回归 `tests/v03-media.test.js`）。
- `npm run check`：JS 语法、精确权限白名单、CSP、manifest/package 版本 0.3.0 通过。
- `npm run package`：`dist/social-publish-assistant-0.3.0.zip`，严格 8 文件白名单及 ZIP 完整性校验；逐文件 SHA-256 与 `extension/` 一致。
- Python 脚本 AST（5 个）、`git diff --check` 通过。
- `scripts/xhs_media_probe.py`：Chrome for Testing **148.0.7778.96**（UA 148.0.0.0），隔离 MV3 + scratch profile，**7/7 PASS**（修复前 2/7）。真实 File/DataTransfer 上传、真实 MV3 消息链；所有 HTTPS 仅本地 fixture 或阻断，无真实平台访问。
- `scripts/xhs_quality_probe.py`：同版 Chrome，原生 decode 暂停的 DOM 对抗探针 **18/18 PASS**（已改为使用真实 upload 返回的媒体基线驱动 text 阶段）。
- `scripts/browser_smoke.py`：同版 Chrome 独立 scratch profile **PASS**（生产原始 manifest；四入口、人工创建、剪贴板往返、编辑失效、未知持久化与阻断、备份冲突不降级、脱敏诊断、320px 无横向溢出；HTTPS 零请求、pageerror 零）。
- `scripts/xhs_browser_smoke.py`：同版 Chrome 独立 scratch profile **PASS**（账号本人确认不可跳过、自动 UUID、唯一空白页自动选、一屏预览、真实单 PNG 上传与全文回读、禁止重复上传、未发布声明不能解除编辑器锁、下一篇沿用 profile、多个空白页必须选、预览后改账号写入前停止、session 变更要求重新确认、刷新重选图片、严格/个人两种绑定流程、320px 无横向溢出、pageerror 零）。仅 scratch 扩展副本预授予原可选同一 creator 单域，`production_permission_prompt_tested:false`。

### 上传媒体连续性（质量复审 Q01 剩余项）

修复前基线（`scripts/xhs_media_probe.py`，修复前实跑）：

| 场景 | 修复前 | 修复后 |
| --- | --- | --- |
| normal（正常 upload→text） | PASS（`form_readback`） | PASS（`form_readback`） |
| upload_wait（上传等待期替换文件与预览） | **FAIL**：仍写全文并记录 `form_readback` | PASS：上传阶段拒绝，标题/正文为空，持久 unknown，重载后拒绝重试 |
| upload_to_text（upload 完成与 text 注入之间替换） | **FAIL**：仍写全文并记录 `form_readback` | PASS：text 阶段拒绝，标题/正文为空，持久 unknown，拒绝重试 |
| final_readback（写正文后 500ms 稳定等待期间替换） | PASS（unknown） | PASS（unknown） |
| same_name_size_bytes（同名、同尺寸 1×1 的替换 PNG） | **FAIL**：仍写全文并记录 `form_readback` | PASS：拒绝（文件/预览基线不符），unknown |
| input_cleared（上传完成等待期清空 FileList） | **FAIL**：仍写全文并记录 `form_readback` | PASS：拒绝（上传文件已变化），unknown |
| preview_only（只替换预览图 `img.src`，FileList 不变） | **FAIL**：仍写全文并记录 `form_readback` | PASS：拒绝（预览像素指纹不符），unknown |

实现要点：

- `extension/xhs-dom.js`：upload 阶段以本次授权字节计算 64×64 预览像素指纹（FNV 双 32 位）与 File 指纹（name/size/type/lastModified），连同精确 URL 与页面身份组成 `mediaBaseline`；上传后每个等待轮次校验 FileList、控件与预览图内容，完成后返回基线。text 阶段必须先提交该基线，重算本次字节指纹并要求与基线一致，此后每次写入前后与 500ms 等待恢复后都以同一基线校验，不再把 text 入口时的页面状态重新认领为基准。基线缺失、字段非法、URL/身份/尺寸/文件/像素任一变化均在写入前停止；上传已发生后的失败按 worker 既有规则保持整次 unknown，不因 text 调用零写而降级为可重试。
- `extension/core.js`：`xhs_stage` 只允许在 `writing_text` 阶段持久化一次 `attempt.mediaBaseline`（结构、目标 URL、绑定身份、文件字段、尺寸、指纹/来源模式校验；禁止覆盖），未知结果、备份与恢复保留该证据。
- `extension/worker.js`：upload 结果必须携带基线，先持久化 `writing_text + mediaBaseline`，再把同一基线传给 text 阶段；缺失或异常一律按已上传后的未知处理。

边界：预览图跨域污染导致无法读取像素时，DOM 提供 `structural` 模式（仅比较 File 指纹、预览 `src`、尺寸）作为保守降级；当前 fixture 与探针均走 `pixel` 模式。真实平台若在不改变图片内容的前提下重写预览 `src` 或清空 FileList，可能被保守拒绝为未知，需在真机验收中确认平台行为。

## F01–F12 覆盖与边界

| 需求 | 实现 / 证据 | 尚缺 |
| --- | --- | --- |
| F01 | 持久 AccountProfile、本地 UUID、明确本人确认、严格模式不降级、session 重确认；Node+XHS smoke | 同名切号不能完全识别，必须明确提示 |
| F02 | 当前已开 creator 页有限只读检查，唯一合格空白页自动选，多页明确选；非空/update 拒绝 | 真机当前选择器兼容性 |
| F03 | 四入口、一屏账号/完整文案/图片确认与填入，常规不展示 tab/revision/JSON；XHS smoke | 桌面工具栏侧栏真机体验 |
| F04 | 本地图缩略图、大小/签名/真实解码/尺寸、媒体摘要修改版本、文件节点保留；上传→填文案媒体基线（像素+文件指纹）跨阶段复验；Node+媒体探针+XHS smoke | 更多格式与多图明确不支持；真机平台 DOM 兼容性 |
| F05 | 三段错误、已证明无副作用可重检、上传后任意基线变化保持 unknown 不可重传；媒体探针与浏览器回归 | 所有线上 selector/上传故障不能由 fixture 穷举 |
| F06 | 持久 uploading/writing_text/readback 阶段；执行/平台观察/人工回执/全文/公开可见分层 | 远端作品全文与公开可见自动核验未实现，UI 明确待核验 |
| F07 | 新插件独立 fixture，无旧桥依赖；设置/README 明确旧桥停用与移除门禁 | **真实独立填表、本人发布、精确 ID 回读尚未执行；不宣称单插件替代验收完成** |
| F08 | schema1→3，迁移原始备份与新队列单次 storage.set，失败保留旧数据；旧字符串不解释平台 ID；Node 故障注入 | 真实用户既有队列升级验收 |
| F09 | 完成人工回执任务可归档，100/500 容量，未知无删除入口，归档仍参与去重；Node | 不提供删除或自动清理 |
| F10 | 用户一次触发一次当前已开页有限检查，无常驻轮询/全账号扫描；XHS smoke 管理页观察 | 非当前已开页不主动全平台检索 |
| F11 | 显式测试标记、单测试任务、结果后暂停、人工恢复与处理测试帖；Node | 真机测试帖的人工处理 |
| F12 | 独立版本化备份 restore、结构验证、按 ID 合并、不降级已有 unknown/receipt、保留媒体基线、恢复 profile 重确认；Node+smoke | 冲突保留本地安全记录，不按昵称自动合并 |

## 实施发现与修复

- 新预览真实解码发现旧合成 PNG 虽然能被浏览器 img 显示，却不能被 createImageBitmap 解码；改用有效 CRC 的合成 PNG，保留损坏图测试，不降低解码要求。
- 修复初版 HTML option 漏标签；真实浏览器发现，不靠语法检查冒充 UI 可用。
- 修复 storage 更新导致文件输入丢失：保留文件 DOM 节点，独立任务更新不重绘当前卡片。
- 修复卡片重绘后错误反馈写入脱离 DOM 的旧节点：错误同时定位当前任务卡。
- 保留上传后未知锁；不再允许以“确认未发布”解除可能已填入的编辑器尝试。
- 上传→填文案跨阶段媒体基线（本轮）：修复上传等待期或两阶段之间替换文件/预览后仍写全文并记录 `form_readback` 的缺陷。浏览器消息链会丢弃 `stableId:null` 键，身份比较改为 nullish 归一，避免个人绑定正常流程被误拒。
- 测试脚手架小修：`xhs_media_probe.py` 修正 `page.evaluate` 函数自调用与版本读取；`xhs_quality_probe.py` 改为真实 upload 返回基线；`xhs_browser_smoke.py` 将侧栏页面 `wait_for_function` 改为 CSP 兼容的 `evaluate` 轮询（生产 CSP 未放宽）。

## 未执行 / 不可冒充

- **独立质量复审尚未进行**：本文件的修复自验不能替代原质量复审的 REQUEST_CHANGES 结论；需独立复验上传等待期、两阶段间隙、同名同尺寸替换、清空 FileList、仅替换预览与正常路径后再判定。
- 未访问日常 Chrome、未触真实平台、未操作旧桥、未调用旧 CLI、未安装驱动、未自动提交、未删除测试帖、未恢复 cron、未 commit/push 或部署 Pages。P2 文件管线与其他平台 API 均不做。
- 真机门禁仍待人工验收：原生授权允许/拒绝/撤销弹窗、工具栏侧栏、真实平台单图上传/暂存/格式与手动发布、精确 ID 正文媒体核对、旧队列隔离迁移。当前不可说“PRD 全部真实验收完成”。

## 复现

```sh
npm test
npm run check
npm run package
TMPDIR=/your/scratch CHROME_BIN='/path/to/chrome-for-testing' python3 scripts/browser_smoke.py
TMPDIR=/your/scratch CHROME_BIN='/path/to/chrome-for-testing' python3 scripts/xhs_browser_smoke.py
TMPDIR=/your/scratch CHROME_BIN='/path/to/chrome-for-testing' python3 scripts/xhs_quality_probe.py
TMPDIR=/your/scratch CHROME_BIN='/path/to/chrome-for-testing' python3 scripts/xhs_media_probe.py
```

请勿把私稿、账号、浏览器 profile 或完整备份放入仓库与公开报告。