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
## v0.4.0（2026-12-21）

### 自动化结果

| 检查 | 结果 |
| --- | --- |
| `npm test`（Node v24.22.3 / 本机 Node v22 复跑） | 62 项通过、0 失败（新增 `tests/v04.test.js` 13 项；含归档恢复回归 1 项） |
| `npm run check` | 全 JS 语法、manifest 0.4.0、精确权限含 `nativeMessaging`、CSP、原生宿主清单检查通过 |
| `npm run package` | 生成 9 文件扩展 ZIP 与 7 文件 + `BRIDGE-INSTALL.txt` 的桥组件 ZIP，逐项白名单与 `testzip()` 通过 |
| `scripts/browser_smoke.py`（Chrome for Testing 148.0.7778.96） | PASS；零 HTTPS、零 pageerror |
| `scripts/xhs_browser_smoke.py`（同上，隔离 fixture） | PASS；21 项检查；仅在 scratch 副本预授予原可选 `https://creator.xiaohongshu.com/*`，JS 原样 |
| `scripts/v04_browser_smoke.py`（同上） | PASS：带图任务包导入预览、增量卡片节点保持、非法包原子拒绝、提案导入、冲突一键三分支、历史分页/筛选/备注、脱敏/完整结果包、诊断、320px 四视图、零 HTTPS、零 pageerror |
| `scripts/native_bridge_smoke.py`（同上） | PASS：生产扩展路径桥连接、CLI `ping/capabilities/build/validate/propose/proposals/summary`、错误 token/协议/禁止动作、提案去重、图片提案拒绝、UI 导入提案、摘要脱敏、零 HTTPS、零 pageerror |

### 轻量性能基准（`node scripts/bench.mjs`，本机 Node 22，纯内存，5 轮中位数）

| 场景 | 中位数 |
| --- | --- |
| 100 条任务包校验 + 导入 | ~4.0 ms |
| 状态序列化（100 条任务） | ~0.08 ms |
| `agentSummary`（100 条任务） | ~0.25 ms |
| `canonical` 签名（100 条任务） | ~0.22 ms |
| `restoreBackup`（500 条归档） | ~4.2 ms |
| `exportResultPackage` 脱敏（500 条归档，输出约 201 KB） | ~3.7 ms |

基准只覆盖核心纯函数；浏览器侧采用按 `canonical` 签名增量渲染未变化卡片、历史默认 30 条分页，避免每次状态更新全量重绘。未做大规模压力测试或跨设备对比，数据仅用于回归量级参考。

### 本轮发现与修复

- 基准构造 500 条归档备份时发现 `restoreBackup` 将“本地不存在”的归档记录推进了 `s.tasks`，会超出活动队列上限并可能让已归档项回到活动列表。已修复：新增归档只进 `archives`；活动/归档同 ID 冲突合并后只进 `archives` 并保留 `submission_unknown` 与全部审计记录；相同内容以归档备份为准时只允许将已结束任务从活动队列移入归档，绝不反向恢复为可发送。新增回归测试覆盖。
- 修复 `scripts/install_native_host.py` 的扩展 ID 推导（`str(path).resolve()` → `str(path.resolve()).encode("utf-8")`），推导值与本机实际扩展 ID `aifmdgeiihoekifhikcbjnoinpkmoafm` 一致。
- 原生宿主已有活跃实例时不再抢占/删除 socket；仅创建者退出时清理。
- 脱敏结果包补齐删除 `id / note / receipt.url / platformObservation.noteId`。
- 浏览器脚手架：CSP 下不使用 `wait_for_function`；Chrome for Testing 在 macOS 从 `<user-data-dir>/NativeMessagingHosts` 读取宿主清单，smoke 自动复制到临时 profile。

### 复现

```sh
npm test
npm run check
npm run package
node scripts/bench.mjs
TMPDIR=/your/scratch CHROME_BIN='/path/to/chrome-for-testing' python3 scripts/browser_smoke.py
TMPDIR=/your/scratch CHROME_BIN='/path/to/chrome-for-testing' python3 scripts/xhs_browser_smoke.py
TMPDIR=/your/scratch CHROME_BIN='/path/to/chrome-for-testing' python3 scripts/v04_browser_smoke.py
TMPDIR=/your/scratch CHROME_BIN='/path/to/chrome-for-testing' python3 scripts/native_bridge_smoke.py
```

### 本机 Chrome 更新验证（2026-12-21）

- 在用户日常 Chrome（Default profile，159.0.8154.108）的 `chrome://extensions` 点击“重新加载”：卡片版本由旧值更新为 **0.4.0**，Service Worker 状态恢复有效，ID 仍为 `aifmdgeiihoekifhikcbjnoinpkmoafm`。
- 重新打开 `sidepanel.html`：新信息架构正常渲染，原 version 1 队列原子迁移到 schema v4，3 条既有草稿与内容完整保留，无错误提示；未创建、编辑、确认或发布任何任务。
- 设置页显示“本地桥已连接（com.kael.social_publish_assistant）· 已处理 0 个请求”。
- 本机执行 `node tools/spa-task.mjs ping` 与 `capabilities`：返回 `ok: true`、`extensionVersion: "0.4.0"`、`host: "com.kael.social_publish_assistant"`、`protocol: "spa-agent/1"`；动作白名单与禁止动作列表符合协议。

### 未执行 / 边界

- 未访问真实平台服务器、未登录真实平台账号、未填写或发布真实帖子、未读取 Cookie/密码、未自动提交。
- 未提交或推送 git；隐私政策页尚未发布到 GitHub Pages；Chrome Web Store 未提交审核。
- 真机门禁仍待用户验收：小红书真实页面单图上传/暂存/手动发布/精确 ID 回读、原生授权弹窗、Chrome 工具栏侧栏桌面体验。

### v0.4.0 视觉刷新复验（2026-12-21 后续）

- 原因：用户反馈侧栏样式仍偏粗糙。重写 `extension/style.css`：顶栏品牌标记与版本胶囊、琥珀色实验提示、三格队列概览、分段式导航、上传拖放区样式、任务卡顶部状态线、更清晰的字号/间距/按钮层级、设置页分区分隔与平台能力卡片。
- 回归：`npm test` 62/62；`npm run check` 通过；`browser_smoke.py`、`xhs_browser_smoke.py`（21 项）、`v04_browser_smoke.py`（含 320px 四视图）全部 PASS；重新执行 `npm run package` 生成 9 文件扩展 ZIP 与桥组件 ZIP。
- 未改业务逻辑、权限、CSP 或存储 schema；版本号保持 0.4.0。

---

## v0.5.0 测试与交付证据（2026-12-21）

### 环境

- macOS（Apple Silicon），Node v24.22.3（宿主安装器选择路径），Python 3.13（Playwright），Chrome for Testing 148.0.7778.96（headless）。
- 浏览器测试全部使用 Playwright route 阻断 HTTPS；XHS smoke 仅在 scratch 副本把原 `optional_host_permissions` 预授予为 `host_permissions`，扩展 JS 原样。
- 原生桥端到端 smoke 通过 `SPA_BRIDGE_DIR` + 临时 native host wrapper/manifest 隔离到临时目录，不干扰用户日常 Chrome 的 bridge socket。

### 自动化结果

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| `npm test` | **71 / 71 通过，0 失败** | 原 62 项 + `tests/v05.test.js` 8 项 + `tests/xhs.test.js` 1 项（上传未知后现场核对归档并解除账号锁；覆盖只读预检、恢复预检与容量、冲突/保留本地草稿、账号排序/引用保护删除、归档摘要 JSON/CSV、冲突审计包、版本/错误码/诊断、MCP stdio 协议与本地校验/图片拒绝/未知工具） |
| `npm run check` | 通过 | 全部 JS 语法、manifest JSON 与精确权限、CSP、版本 0.5.0、native host 清单检查 |
| `scripts/browser_smoke.py` | PASS | 四入口、剪贴板、未知锁、备份冲突、键盘焦点、320px、零 HTTPS、零 page error |
| `scripts/xhs_browser_smoke.py` | PASS | 含真实 fixture 编辑器只读健康检查（`xhs-dom-2`、图文编辑页、`.health-cell.is-ok ≥ 3`、无警告、`health.readOnly === true`）；其余 XHS 填表/回读/管理页观察回归通过 |
| `scripts/v04_browser_smoke.py` | PASS | 任务包+图片、冲突并排审计与一键处理、发布记录分页、320px 四视图等原 10 项 |
| `scripts/v05_browser_smoke.py` | PASS | 11 项：回执即时预检不改状态（错误 `RECEIPT_INVALID`、合法显示“仅为只读预检”）、恢复预检取消零写入/确认后新增任务、账号排序与引用中删除禁用/未使用可删除、无权限健康检查 `PERMISSION_REQUIRED`、错误码表 12 行、归档摘要 JSON/CSV 不含正文+CSV BOM+公式注入防护（tags 单元 `"'=SUM(1,1)、归档"`）、冲突审计导出双方记录、深色默认+主题切换持久化、320px 无横向溢出、零 HTTPS、零 page error |
| `scripts/native_bridge_smoke.py` | PASS | 10 项：可信宿主连接、CLI ping/capabilities（0.5.0）、坏 token/协议/禁用动作拒绝、build/validate/propose/dedupe/list、脱敏、图片包拒绝、用户点击导入提案、MCP stdio 经受限桥完成 capabilities/summary/propose/list 且输出无秘密文本、零 HTTPS、零 page error |
| `npm run package` | 通过 | `dist/social-publish-assistant-0.5.0.zip`：约 86KB，13 个白名单文件（含真机适配修复）；`dist/social-publish-assistant-0.5.0-bridge.zip`：约 45KB，8 个组件文件 + 安装说明；ZIP 完整性断言通过 |

### 本轮修复记录

- `extension/xhs-dom.js`：健康分支内 `uniqueText` 触发 TDZ，被外层 try/catch 吞掉并误报 `PAGE_CHANGED`；改为健康分支内局部 `readUniqueText`，fixture 健康检查通过。
- `extension/worker.js`：`profile_move` / `profile_delete` 被命令白名单拦截为“不支持的外部命令”，已加入 `allowed` 数组并通过 v05 browser smoke。
- `native-host/host.mjs`、`tools/spa-task.mjs`、`tools/spa-mcp.mjs`：新增 `SPA_BRIDGE_DIR` 运行时目录覆盖，仅用于隔离测试/自定义环境；默认路径不变。
- 商店截图/图标：`scripts/make_icons.py` 生成黑金“发”字图标；`scripts/capture_store_screens.py` 捕获真实 UI，`scripts/compose_store_screens.py` 合成 3 张 1280×800 商店图；`store/listing.md` 扩展白名单文件数已修正为 13。

### 本机 Chrome 0.5.0 更新验证（2026-12-21）

- 用户日常 Chrome（Default profile，159.0.8154.108）在 `chrome://extensions` 对 `aifmdgeiihoekifhikcbjnoinpkmoafm` 点击“重新加载”：卡片版本由 `0.4.0` 变为 **`0.5.0`**，显示“已重新加载”，Service Worker 有效，扩展 ID 不变。
- 打开 `sidepanel.html`：深色“玄夜黑金”顶栏显示 `0.5.0` 与主题切换按钮；既有队列原样保留（待办 3：1 个 X 已交接 + 2 个小红书草稿），无迁移或错误提示；未创建、编辑、确认或发布任何任务。
- 设置页显示“本地桥已连接（com.kael.social_publish_assistant）· 已处理 3 个请求”；真实 Chrome 中通过 GUI 截图确认黑色背景、金色主按钮、金色状态线与宋体标题正常渲染。
- 本机执行 `node tools/spa-task.mjs ping`：`ok: true`、`extensionVersion: "0.5.0"`、`host: "com.kael.social_publish_assistant"`。
- `capabilities`：`extensionVersion: "0.5.0"`、`adapterVersion: "xhs-dom-2"`、`errorCodes` 返回完整 12 项固定数组。

### 未执行 / 边界

- 未访问真实平台服务器、未登录真实平台账号、未填写或发布真实帖子、未读取 Cookie 或密码、未自动提交。
- 真机验证完成后，扩展修复与站点更新已纳入提交/推送；Chrome Web Store 尚未提交，能否上架与审核结果以 Google 实际规则为准。
- 真机小红书单图上传、标题正文填入、表单回读已验证；暂存/手动发布、精确 ID 管理页回读与原生授权弹窗仍待用户验收。


## 真实小红书平台真机验证（2026-12-21）

### 环境与边界

- 用户日常 Chrome（profile 落日余晖，已登录账号“张永亮说AI”）打开真实 `https://creator.xiaohongshu.com/publish/publish` 普通图文编辑页；扩展通过“检查当前页面 → 重新确认 → 保存账号确认 → 预览 → 确认并填入”执行。
- 仅上传测试图 `/tmp/spa_real_test.png`（1080×1440 PNG，46112 字节），填入标题“真机适配测试稿3”与正文“真实小红书适配验证，仅填入草稿不发布。”；**从未点击“发布”或“暂存离开”**。
- 真实页面最终可见：标题、正文、图片缩略图与右侧笔记预览均正确，扩展结果卡显示“已填入创作中心，尚未发布”，证据为“表单已回读”。

### 真机暴露并修复的问题

1. **编辑页懒加载**：真实上传图片前 DOM 没有标题输入框与正文编辑器（健康检查 title/body 命中 0）。修复：`xhs-dom.js` 新增 `editorLazy`，`health` 返回 `editorLazy`；`worker.js` 对“空页 + 唯一上传控件 + 标题/正文未挂载”不误报 `PAGE_CHANGED`；`prepare/fill` 的 upload 阶段只要求上传控件，上传后等待标题/正文就绪。
2. **上传后上传控件消失/清空**：真实平台首次上传后 `input[type=file]` 清空并可能再挂载一个同 accept 的空控件。修复：`assertMedia` 不再要求唯一 `fileControl()`，改为只校验“仍在且有文件”的控件；重复空控件不视为异常；`fileControl()` 仅用于上传前定位。
3. **图片选择器过宽**：真实页面 `.image-preview img` 同时匹配头像、侧栏预览图（3 个），导致 `单图状态已变化`。修复：真实缩略图为 `.img.preview`（父级 `.format-img`），选择器改为 `.img.preview, .img-container img, .upload-preview img`（去除 `.image-preview img`）。
4. **ProseMirror 正文写入**：真实正文为 `div.tiptap.ProseMirror[contenteditable="true"]`，直接替换子节点不会同步编辑器状态。修复：`write` 对 contenteditable 使用 `execCommand('insertText')` 并派发 `change`，回读通过。
5. **上传未知任务无法解账号锁**：前几轮失败留下带 `xhs.attempt` 的 `submission_unknown` 任务，原 `reconcile` 拒绝带 attempt 的未知任务，导致账号锁死。修复：新增 `reconcile_uploaded`（要求 `submission_unknown + xhs.attempt + 明确勾选 + 账号一致 + 备注≥10 字`），原任务完整归档留证并标记 `reconciliation.attested=true`，`locked()` 对该类归档不锁账号；侧栏未知任务卡新增“现场核对后归档留证并解除账号锁”表单。新增 Node 测试 1 项（71/71 通过）。

### 遗留现场

- 真机调试过程在小红书账号草稿箱留下多条测试草稿（图片为测试图，无标题/正文，均未发布）；最新一条“真机适配测试稿3”已填入标题/正文/图片，等待用户检查后决定保留、手动发布或删除。
- 前两轮失败任务已通过“现场核对后归档留证”归档进扩展 `archives`；最新成功任务为“已填入创作中心，尚未发布”，账号处于正常串行锁定，用户发布并记录回执或对账后可解除。

## v0.6.0 测试与交付证据（2026-12-22）

### 范围

v0.6.0 新增明确委托的单篇小红书受限填入通道（`xhs.media.put` / `xhs.draft.import` / `xhs.draft.preview` / `xhs.draft.fill`），并补齐独立的规格复审、质量审查与修复复审。未新增 Chrome 权限、CSP 变更、网络访问或存储 schema；`APP_VERSION`、manifest、package、native host 与桥版本统一为 `0.6.0`。

### 实际执行结果

| 检查 | 结果 | 证据摘要 |
|---|---|---|
| `npm test` | 99 passed / 0 failed | Node 回归 + 21 个真实浏览器媒体连续性场景 + 18 个编辑器连续性场景 + 5 个历史测试会话审计清理场景；需 Playwright Python 与 Chrome for Testing，缺失时失败不跳过 |
| `npm run check` | 通过 | 全部 JS 语法、manifest 精确权限、CSP、版本 0.6.0 与 native host 清单 |
| `npm run package` | 通过 | `dist/social-publish-assistant-0.6.0.zip`（15 个白名单文件，含 `history-retirement.js`）；`dist/social-publish-assistant-0.6.0-bridge.zip`（9 个组件文件 + BRIDGE-INSTALL.txt）；ZIP 完整性断言通过 |
| `scripts/browser_smoke.py` | PASS | Chrome for Testing 148，四入口、人工交接、未知拒重试、备份冲突、320px、零 HTTPS/零 page error |
| `scripts/xhs_browser_smoke.py` | PASS | 隔离小红书 fixture：健康检查、单图上传/回读、账号锁、跨面板失效、测试暂停、320px；scratch 预授予原单域 optional host，生产 JS 逐字节不变 |
| `scripts/v04_browser_smoke.py` | PASS | 任务包 JSON+图片、提案人工导入、冲突一键处理、分页筛选、结果包与诊断 |
| `scripts/v05_browser_smoke.py` | PASS | 回执预检、恢复预检、账号排序/删除、错误码 12 项、归档摘要/冲突审计、深浅主题、320px |
| `scripts/history_retirement_smoke.py` | PASS | 真实 scratch MV3 worker + 认证 Unix Socket：四个精确具名历史测试任务、目录 0700/文件 0600 新鲜完整备份、陈旧快照/伪造宿主凭据拒绝、仅移出四项并保留完整 `retirements[]` 审计、重复拒绝、恢复不复活、平台写入 0 |
| `scripts/agent_fill_smoke.py` | PASS | 真实 scratch MV3 → 原生宿主 → 认证 Unix Socket → 固定 DOM 适配器：分块单图真实解码、已有合成个人声明复用、导入审计与媒体摘要、首次 preview 冻结且换 tab/URL 拒绝、同一目标幂等、真实上传+全文回读、持久化 attempt 与二次 fill 拒绝、零提交/零平台网络 |
| `scripts/native_bridge_smoke.py` | PASS | 生产扩展连接原生宿主、CLI ping/capabilities、坏 token/协议/禁用动作拒绝、build/validate/propose/dedupe/list、脱敏、图片提案拒绝、MCP stdio、零 HTTPS/零 page error |

### 独立评审与边界

- 规格初审阻断（个人别名 UUID 锁、同授权换目标 preview）已修复并经独立规格复审 `SPEC_PASS`；质量审查发现 P1 媒体字节连续性与 Q2 编辑器 focus 恢复旧稿覆盖，均已修复，`docs/reviews/2026-12-22-authorized-ai-fill-editor-rereview.md` 结论为 `APPROVED`。
- 四项具名历史测试会话清理（`xhs.history.prepare` / `xhs.history.retire`）仅提供 CLI/原生桥受限动作，无侧栏通用删除入口；新鲜私有完整备份失败、计划过期、快照变化或备份摘要/权限变化都不清理。完整原始文本仍保留在本机私有审计与备份中（非安全擦除），不声明远端未发布；一次发布动作本版未实现。
- 所有新增浏览器测试仅使用 Chrome for Testing 与 scratch profile / 本地 fixture；本机日常 Chrome 未重载、真实账号未填入、未发布、未操作真实草稿箱或未知锁。
- 平台真实首篇委托填入/发布、原生权限弹窗与桌面工具栏侧栏仍待用户验收；X 真实人工交接测试仍未完成确认。
