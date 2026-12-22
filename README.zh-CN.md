# 社媒发布助手 v0.5.0

[English](README.md) | 简体中文

Chrome MV3 中文侧栏，无 npm 依赖。四入口：待发布、新建稿件、发布记录、设置。**不自动提交，不连接平台 API，不读取 Cookie/密码。**

> **2026-12-22 开发增补（待独立评审与真机验收）**：新增明确委托的单篇小红书受限导入→完整预览→一次填入，含分块单图传输、真实解码、任务/账号/媒体摘要/tab/URL绑定与委托来源审计。通过 `spa-task.mjs request request.json` 调用四个 `xhs.*` 白名单动作；generic task写接口仍禁止，MCP仍只读/提案。下文旧版“AI只能提案/含图只能侧栏”的说明不适用于这个有明确授权的新通道。无发布/删除、任意JS或路径读取；首次个人账号声明仍本人完成。协议与字段见[开发增补](docs/protocol/agent-protocol-v1.md)，操作顺序见[Skill](skills/social-publish-assistant/SKILL.md)。未操作日常Chrome、未填真实稿或发布。版本仍0.5.0，使用前以capabilities.actions探测。

v0.5.0 完成 v0.4 PRD 遗留的 P1 项，并重做视觉与协作接口：默认 **玄夜黑金** 深色工作台（可切换浅色并持久化）；新增适配健康只读检查、统一错误码表、回执输入即时预检、恢复前预检摘要、归档摘要 JSON/CSV 导出、冲突审计包、账号别名排序/删除、只读/提案型 MCP stdio 封装，以及 Chrome Web Store 上架材料。2026-12-21 在真实 Chrome 的小红书创作中心完成单图上传、标题正文填入与表单回读（未点击发布）；真机暴露的懒加载、上传后控件消失/重复、ProseMirror 写入和未知任务归档解锁问题已修复。设计见 [v0.4 PRD](docs/prd/iteration-v0.4.md) 与 [v0.5 PRD](docs/prd/iteration-v0.5.md)，协议见 [agent-protocol-v1](docs/protocol/agent-protocol-v1.md)，证据见 [测试记录](docs/TEST-RESULTS.md)。

## 界面截图

在线介绍页（英文默认，可切换中文）：[English](https://kaelzhang321.github.io/social-publish-assistant/) · [中文](https://kaelzhang321.github.io/social-publish-assistant/zh.html)

<table>
<tr>
<td><img src="store/screenshots/01-pending-workbench.png" alt="待发布工作台：玄夜黑金界面、任务队列与人工交接卡片" width="100%"></td>
</tr>
<tr>
<td width="50%"><img src="store/screenshots/02-history-records.png" alt="发布记录：人工回执、筛选与证据状态" width="100%"></td>
<td width="50%"><img src="store/screenshots/03-health-bridge.png" alt="设置：适配健康只读检查与本地桥" width="100%"></td>
</tr>
</table>

> 以上为 v0.5.0 扩展侧栏真实界面合成图（1280×800）；不包含任何真实账号或密钥。

## 能力与证据

| 平台 | v0.5.0 能力 | 实测范围 / 状态 |
| --- | --- | --- |
| 小红书 | 本地账号 UUID、本人确认、空白普通图文页单图填入、表单全文回读、管理页精确标题 + ID + 显式状态观察；适配健康只读检查；任务卡展示目标昵称、图片预览、进度步骤 | 隔离 Chrome fixture 已测；真实 Chrome 已实测单图上传、标题正文填入与表单回读（未点击发布），**实验中** |
| X | 保守加权 280 预算、复制、人工入口、人工回执、回执即时预检 | 本地流程已测；无 API / 自动提交 |
| 微博 | 2000 字本地预算、复制、人工入口、人工回执 | 本地规则已测；无自动提交 |
| 公众号 | 必填标题、复制、人工入口、人工回执 | 本地规则已测；不连接私有脚本 |
| Substack | 必填标题、复制、人工入口、人工回执，默认草稿意图 | 本地规则已测；不支持群发 / API |

小红书仅 PNG/JPEG 单图 ≤5 MiB；校验 MIME 签名、真实解码和尺寸（单边≤20000，≤4000 万像素）。标题≤20、正文≤1000 UTF-16 单元。上传阶段生成并持久化媒体基线（文件指纹 + 64×64 预览像素指纹，连同精确 URL 与绑定身份），跨“上传→填文案”两阶段复验；阶段之间变化即停止后续写入并保持未知，不重试。无多图、视频、长文、旧稿更新、自动切模式、自动登录或提交。

证据独立显示：执行 / 平台状态 / 全文核对 / 公开可见。表单回读不是发布成功；管理页观察不是全文帖子或公开可见证明。人工回执永远标记 `user_recorded_not_remotely_verified`。

## v0.5.0 新增

- **玄夜黑金 UI 重做**：默认深色黑曜石 + 香槟金视觉系统（宋体标题、暗色玻璃卡片、金色渐变主操作、状态顶线、金色虚线上传区、分组色点）；右上角可切换浅色并持久化到 `localStorage['spa-theme']`。保留全部功能选择器、键盘焦点、增量渲染与 320px 适配。
- **适配健康只读检查**：设置页“检查当前页面”只读遍历已打开的小红书创作中心标签页，返回页面类型、登录/风险提示、选择器命中数、绑定要求、可见账号身份与 `adapterVersion: xhs-dom-2`；不点击、不输入、不上传。未授权时返回 `PERMISSION_REQUIRED`，无标签页返回 `UNSUPPORTED_PAGE`。
- **统一错误码表**：`ERROR_CODES` 固定 12 项（`PERMISSION_REQUIRED / LOGIN_REQUIRED / RISK_PROMPT / UNSUPPORTED_PAGE / PAGE_NOT_EMPTY / MEDIA_BASELINE_CHANGED / PAGE_CHANGED / UNKNOWN_KEEP_LOCK / RECEIPT_INVALID / RESTORE_CONFLICT / PRECHECK_FAILED / RESULT_UNKNOWN`）；诊断、结果包、原生桥 `capabilities` 与界面共用。
- **回执输入即时预检**：小红书任务卡输入回执链接时即时显示格式/域名/账号匹配结果（`previewReceipt`），只读校验，不落库、不改变任务状态；保存时仍执行完整校验。
- **恢复前预检摘要**：选择备份文件后先显示只读预检卡片（新增任务、新增归档、未变化、冲突隔离、保留本地草稿、新增账号、容量与冲突告警）；点击“取消”不写入，点击“确认恢复”才执行。
- **归档摘要导出**：发布记录页可导出 JSON 与 CSV（UTF-8 BOM）；包含状态、账号、标题、回执链接、校验标志、标签、备注、冲突统计等，不含正文；CSV 对 `= + - @` 开头的单元格加前缀单引号防表格公式注入。
- **独立冲突审计包**：导出当前活动与归档中带冲突的双方原始记录、回执、attempt、日志与处理结果，含完整私稿与链接，导出前二次确认。
- **账号别名排序/删除**：设置页支持上移/下移/重新确认/删除；仍被任何任务或归档引用的账号禁用删除并提示引用数，确保历史不受影响。
- **MCP stdio 封装**：新增 `tools/spa-mcp.mjs`（零依赖），暴露 `spa_capabilities / spa_list_proposals / spa_read_summary / spa_validate_package / spa_propose_package`；仅只读/提案，转发到既有受限原生桥；含图片任务包返回 `IMAGES_REQUIRE_PANEL_IMPORT`。
- **本地 AI 桥增强**：`ping` 返回 `extensionVersion: 0.5.0` 与宿主名；`capabilities` 额外返回 `adapterVersion: xhs-dom-2` 与 `errorCodes`；运行期错误回复带固定 `code` 与下一步建议；支持 `SPA_BRIDGE_DIR` 环境变量覆盖运行时目录（用于隔离测试，默认不变）。
- **Chrome Web Store 材料**：`store/icon-128.png`、3 张 1280×800 真实 UI 合成截图、`store/listing.md`（商品文案、单一用途、权限理由、远程代码声明、隐私实践、审核说明、更新机制与提交清单）；扩展内新增 16/32/48/128 品牌图标。

### 延续自 v0.4 的能力

- **任务包 v1 与图片**：侧栏“导入任务包”可同时选择 1 个 JSON 与同名 PNG/JPEG；任务包 `images` 最多 1 项 `{name}`，侧栏补齐 `digest/type/width/height/size` 后原子导入；未知字段/状态注入/超长/无匹配账号/缺图片整包拒绝；图片二进制不落库、不进结果包与桥。
- **AI 待确认任务包**：桥提交的提案显示在“待发布”顶部，仅在用户点击“导入为草稿”后进入队列；按任务去重、最多 5 个。
- **恢复冲突一键处理**：并排展示双方记录，三选一（确认未发布恢复草稿 / 记录为已发布人工回执 / 归档留证），要求勾选声明与依据或合法 HTTPS 回执链接；双方原始记录保存在审计字段。
- **发布记录**：平台/状态/关键词/日期筛选，默认 30 条分页；备注与标签不改变状态与可发送性。
- **结果包与诊断**：脱敏结果包（默认，无标题/正文/账号/链接/备注/内部 ID）、完整结果包（需确认）、脱敏诊断；原生桥 `result.summary` 永远脱敏。

## 安装与日常使用

1. Chrome 116+ → `chrome://extensions` → 开发者模式 → 加载已解压扩展 → 选择 `extension/`；或 `npm run package` 后解压 `dist/social-publish-assistant-0.5.0.zip` 加载（13 个白名单文件，源码 ZIP 不是 CRX）。
2. 升级保留原加载路径，在扩展卡片 Reload，关闭重开侧栏，核对 **0.5.0**；本地 schema 仍为 v4，v1/v3 首次读写原子迁移并分别保留 `migrationBackupV1` / `migrationBackupV3`。
3. **保持旧 XHS Bridge 停用但不要卸载，不运行旧 CLI。** 新插件独立真机填表、本人发布、精确 ID 回读与所需工作流覆盖且用户同意后，才允许手动移除旧桥。
4. 设置 → 连接小红书：仅由本人点击请求 `https://creator.xiaohongshu.com/*`，已有权限不重复请求。先手动登录并打开空白普通图文页；唯一安全页自动选，多个安全页明确选择；旧内容、旧图、update / 未知参数页拒绝写入。
5. 本人确认当前昵称，可填中文别名；自动生成内部 UUID。个人确认不是平台认证；可见稳定 ID 时可严格绑定，不自动降级。可调整别名顺序；被任务或归档引用的配置不可删除。
6. 新建稿件选择常用账号 → 选图 → 检查并预览 → 一屏核对账号、标题、完整正文、图片 → **确认并填入（只填入，不发布）**。
7. 填完前往创作中心，人工检查排版后由用户手动发布。打开目标账号管理页，点击“我已操作，检查结果（只读一次）”；没有唯一精确标题、24 位 ID、显式状态即保持未知，不重发。按精确 ID 核对后保存人工回执。

每篇仍重新检查精确 tab / URL / revision / 昵称与稳定 ID 或本人声明；浏览器重启后登录上下文不明须重新确认账号。权限拒绝或撤销时人工复制仍可用。

## 恢复、归档与备份

- 副作用前持久化唯一执行尝试；同账号锁由单 worker 串行保存。重复点击、多窗口、worker 中断均不能发起第二次可能写入的执行；本地锁不约束外部工具与人工竞写。
- 明确由适配器返回“未产生副作用”的失败可重新检查；上传后报错、超时或无法确认注入结果按未知处理，不重复上传。错误分“发生什么 / 有没有可能写入 / 现在能做什么”。
- 恢复冲突隔离为 `submission_unknown` 并保留双方记录；可一键三选一：确认未发布恢复草稿（固定声明 + ≥10 字依据）、记录为已发布人工回执（固定声明 + 合法 HTTPS 链接）、归档留证不再发送。
- 完成且有人工回执的任务可归档；队列上限 100、归档 500、待确认任务包 5，每任务日志 500；没有自动删帖或自动清理记录。
- 恢复前先显示只读预检摘要；真正恢复按 ID 合并，现有未知/已发锁不被草稿覆盖，冲突保留双方证据；备份格式 `format=social-publish-backup, version=1, state.version=4`。
- 归档摘要 JSON/CSV 不含正文；冲突审计包含完整双方记录、私稿与回执链接，请仅在本地保管。
- 测试模式仅单平台单测试任务，得到填入结果或未知即暂停；由本人处理测试帖后明确恢复。
- 图片二进制只在侧栏内存与执行消息中，不永久保存；刷新/重启请重新选图。

## 本地 AI 桥（Orca / OpenCode / MCP）

```sh
python3 scripts/install_native_host.py        # 写入 Chrome Native Messaging 清单与本机 launcher
# 在 chrome://extensions 重新加载 0.5.0 扩展，打开一次侧栏，设置页确认“本地桥已连接”
node tools/spa-task.mjs ping
node tools/spa-task.mjs capabilities
node tools/spa-task.mjs build drafts.json --out package.json --tool opencode
node tools/spa-task.mjs validate package.json
node tools/spa-task.mjs propose package.json  # 纯文案任务包 → 待确认提案
node tools/spa-task.mjs proposals
node tools/spa-task.mjs summary
```

MCP 客户端配置（stdio，零依赖）：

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

MCP 工具：`spa_capabilities`、`spa_list_proposals`、`spa_read_summary`、`spa_validate_package`、`spa_propose_package`。只读/提案，不提供导入草稿、确认、填入、回执、恢复、归档或冲突处理；含图片任务包返回 `IMAGES_REQUIRE_PANEL_IMPORT`，需用户在“待发布 → 导入任务包”同时选择 JSON 与图片文件。`spa-task.mjs` 与 `spa-mcp.mjs` 支持 `SPA_BRIDGE_DIR` 覆盖运行时目录（默认 `~/Library/Application Support/social-publish-assistant/bridge` 等）。

- 完整动作白名单、错误码、令牌与排查见 [协议文档](docs/protocol/agent-protocol-v1.md)；给 AI 工具的操作规范见 [SKILL.md](skills/social-publish-assistant/SKILL.md)。
- 发布包：`dist/social-publish-assistant-0.5.0.zip`（13 个扩展文件，可加载/上传商店）；`dist/social-publish-assistant-0.5.0-bridge.zip`（本地桥组件 + 安装说明；解压后用 `--extension-id` 指向已加载扩展 ID）。
- Chrome Web Store 提交材料见 [store/listing.md](store/listing.md)；提交与最终审核由用户操作，规则以 Google 实际要求为准。

## 权限与隐私

`manifest.permissions` 精确为 `storage / sidePanel / clipboardWrite / scripting / nativeMessaging`，可选 `https://creator.xiaohongshu.com/*`；无 `host_permissions`、`content_scripts`、`externally_connectable`、`web_accessible_resources`；CSP `script-src 'self'; object-src 'none'; connect-src 'none'`。固定 DOM 函数仅顶层 isolated world，inspect / fill / readback / health 白名单；health 零写入。无 cookies、密码、debugger、webRequest、任意代码执行接口、反检测、平台 API、外部消息、全域监控。观察只由用户触发，一次请求有限检查当前已打开页面，不持续轮询、不全账号扫描。

`chrome.storage.local` 不是加密保险箱。备份、完整结果包、归档摘要与冲突审计包含私稿、账号或回执链接，请本地保管。默认脱敏诊断与脱敏结果包不含正文、身份、URL 或图片。新稿 JSON 最多 512000 字节；恢复最多 5MB。详见 [隐私政策](docs/privacy.html)。

## 验证

```sh
npm test
npm run check
npm run package
# 需 Python Playwright 与 Chrome for Testing；全部 HTTPS 阻断
TMPDIR=/your/scratch CHROME_BIN='/path/to/chrome-for-testing' python3 scripts/browser_smoke.py
TMPDIR=/your/scratch CHROME_BIN='/path/to/chrome-for-testing' python3 scripts/xhs_browser_smoke.py
TMPDIR=/your/scratch CHROME_BIN='/path/to/chrome-for-testing' python3 scripts/v04_browser_smoke.py
TMPDIR=/your/scratch CHROME_BIN='/path/to/chrome-for-testing' python3 scripts/v05_browser_smoke.py
# 原生桥端到端（需先运行 install_native_host.py）
TMPDIR=/your/scratch CHROME_BIN='/path/to/chrome-for-testing' python3 scripts/native_bridge_smoke.py
```

Node 18+、Python3；smoke 另需 Python Playwright。v0.5.0 通过 Node 回归（71 项）、`npm run check`、v0.3 两套浏览器 smoke、v0.4 浏览器 smoke、v0.5 浏览器 smoke、原生桥端到端 smoke（含 MCP stdio）。2026-12-21 在真实 Chrome 的小红书创作中心完成单图上传、标题正文填入与表单回读（未点击发布）；X 真实人工交接测试进行中。XHS smoke 仅在 scratch 副本预授予原单域 optional host，JS 原样；原生授权弹窗与桌面工具栏侧栏仍须用户验收。

## 尚未实现（诚实边界）

- 小红书真机上传/填表/发布尚未验收；不提供自动提交、视频、多图、长文或旧稿更新。
- 更多平台原生适配、云同步/团队协作、图片本地持久化、自动提交与平台 API 未纳入本期，需另行隐私与风险评估。
- Chrome Web Store 能否上架以实际规则与审核结果为准；`docs/privacy.html` 已部署到 GitHub Pages，隐私政策 URL 已写入 `store/listing.md`；当前未执行商店提交。
- 原创 MIT；[参考与许可证](docs/REFERENCES.md)。
