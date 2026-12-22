# 社媒发布助手 v0.6.0

[English](README.md) | 简体中文

Chrome MV3 侧栏，无 npm 依赖。四入口：待发布、新建稿件、发布记录、设置。**不自动提交，不连接平台 API，不读取 Cookie/密码。**

v0.6.0 新增面向 Orca、OpenCode 等本地 AI 工具的**明确委托、可审计的单篇小红书填入通道**：分块单图传输、真实解码、冻结完整预览、一次性填入许可、委托来源审计，以及上传→文本两阶段的字节与编辑器连续性守卫。默认 AI 模式仍是只读/提案；泛用任务写入与 MCP 变更入口继续关闭，未新增 Chrome 权限或改变 CSP，本地数据 schema 仍为 v4。v0.5.0 的玄夜黑金工作台、适配健康只读检查、回执预检、冲突审计、归档摘要与只读/提案型 MCP 均保留。2026-12-21 在真实 Chrome 的小红书创作中心完成单图上传、标题正文填入与表单回读（未点击发布）；新的委托通道已通过隔离 MV3/原生 Socket fixture 与独立规格、质量复审，但真实账号委托填入与发布仍未验收。详见 [协议](docs/protocol/agent-protocol-v1.md)、[Skill](skills/social-publish-assistant/SKILL.md)、[实现计划](docs/plans/2026-12-22-authorized-ai-fill.md) 与 [测试记录](docs/TEST-RESULTS.md)。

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

> 以上为 v0.6.0 扩展侧栏真实界面合成图（1280×800）；不包含任何真实账号或密钥。

## 能力与证据

| 平台 / 通道 | v0.6.0 能力 | 实测范围 / 状态 |
| --- | --- | --- |
| 小红书（侧栏） | 本地账号 UUID、本人确认、空白普通图文页单图填入、表单全文回读、管理页精确标题 + ID + 显式状态观察；适配健康只读检查；任务卡展示目标昵称、图片预览、进度步骤 | 隔离 Chrome fixture 已测；2026-12-21 真实 Chrome 已实测单图上传、标题正文填入与表单回读（未点击发布），**实验中** |
| 小红书（委托本地 AI） | 四个固定动作：`xhs.media.put`、`xhs.draft.import`、`xhs.draft.preview`、`xhs.draft.fill`；逐篇明确授权记录、仅复用已有本人声明账号、预览冻结到精确 tab/URL/快照/媒体、一次性填入许可、持久化 attempt 与未知锁 | 隔离 MV3 → 原生宿主 → 认证 Unix Socket → 固定适配器 fixture（上传、全文回读、重复/过期/未知拒绝）已测；**真实账号委托填入与发布尚未验收** |
| X | 保守加权 280 预算、复制、人工入口、人工回执、回执即时预检 | 本地流程已测；无 API / 自动提交 |
| 微博 | 2000 字本地预算、复制、人工入口、人工回执 | 本地规则已测；无自动提交 |
| 公众号 | 必填标题、复制、人工入口、人工回执 | 本地规则已测；不连接私有脚本 |
| Substack | 必填标题、复制、人工入口、人工回执，默认草稿意图 | 本地规则已测；不支持群发 / API |
| 本地 AI 默认模式 | 提案/只读桥（`ping`、`capabilities`、`task.package.propose`、`task.package.list`、`result.summary`）与五个 MCP 只读/提案工具 | 原生桥端到端与 MCP stdio smoke 通过 |

小红书仅 PNG/JPEG 单图 ≤5 MiB；校验 MIME 签名、真实解码和尺寸（单边≤20000，≤4000 万像素）。标题≤20、正文≤1000 UTF-16 单元。上传阶段生成并持久化媒体基线（文件指纹 + 64×64 预览像素指纹 + SHA-256 字节摘要 + 精确 URL 与绑定身份）；文本阶段固定原 `File` 引用，并在每个异步与同步边界复验本次授权字节摘要与控件。文本写入守卫在首个 await 前固定标题、正文两个节点与各自精确阶段文本；focus/input 回调恢复旧稿会拒绝并落未知，不返回 `form_readback`。任意变化都会停止后续写入并保持未知，不重试。无多图、视频、长文、旧稿更新、自动切模式、自动登录或提交。

证据独立显示：执行 / 平台状态 / 全文核对 / 公开可见。表单回读不是发布成功；管理页观察不是全文帖子或公开可见证明。人工回执永远标记 `user_recorded_not_remotely_verified`。

## v0.6.0 新增

- **明确委托的单篇小红书填入**：本地调用者通过 `node tools/spa-task.mjs request /absolute/path/request.json` 调用四个固定动作：`xhs.media.put`（按序 base64 分块；单图 ≤5 MiB，仅 worker 内存，10 分钟有效）、`xhs.draft.import`（单个小红书任务 + 匹配图片）、`xhs.draft.preview`（对精确创作中心编辑器只读检查并返回完整私稿预览）、`xhs.draft.fill`（一次性填入并只返回表单 observation）。泛用 `task.import/confirm/fill`、提交、删除、回执、恢复、归档与设置修改继续禁止。
- **委托审计与范围绑定**：`authorization` 必须精确为 `{intent:"fill_only", scope:"single_xhs_draft", userInstruction}`，审计来源记为 `authenticated_local_caller_delegation`，不冒充真人点击或平台认证。只能复用已有同会话本人声明/稳定 ID 配置；AI 不能创建个人账号声明。首次成功 preview 将 authorizationId 冻结到完整快照与精确 tabId/URL；换 tab/URL/revision/media/profile 拒绝且不覆盖原预览。一份内存许可仅消费一次；未知/人工对账锁绝不重试。
- **媒体与编辑器连续性守卫**：上传→文本阶段使用 SHA-256 与不可变 `File` 引用；每个 await/守卫复验账号、精确 URL、风险、控件、文件字节与允许文本状态。标题/正文节点与精确阶段文本在写入前固定，focus/input 同步回调恢复旧稿时落 `submission_unknown` 而非 `form_readback`。
- **宿主与 CLI 加固**：原生请求与侧栏命令共用同一 worker 串行队列；拒绝重复 pending request ID；有状态动作的传输失败保守标注 `possibleWrite`；宿主/CLI 错误带固定 code 与下一步。桥组件包包含更新后的协议与 Skill。
- **可审计历史测试清理（仅 CLI）**：`xhs.history.prepare` / `xhs.history.retire` 仅允许在原生宿主写出并回读一份新鲜私有完整备份（目录 `0700`、文件 `0600`）后，将四个精确具名的本地小红书测试会话移出工作队列/归档。完整原始记录、委托授权、备份凭据与 `remote_status_unknown` 保留在独立 `retirements[]` 审计中；没有通用删除界面，不声明远端状态，恢复也不能复活这些 ID。这是一次性维护，不是发布功能。
- **验证**：Node 回归 99 项通过，其中包含 21 个真实浏览器媒体连续性场景和 18 个编辑器连续性场景；`agent_fill_smoke.py`、`history_retirement_smoke.py` 与 `native_bridge_smoke.py` 在 scratch Chrome MV3 → 原生宿主 → 认证 Socket fixture 上通过；`npm run check` 与打包白名单校验通过。未新增 Chrome 权限、CSP 变更、网络访问或存储 schema。

### v0.5.0 基线

v0.5.0 交付了默认**玄夜黑金**工作台与可持久化浅色模式、适配健康只读检查、12 项统一错误码、回执即时预检、恢复前预检摘要、归档摘要 JSON/CSV、独立冲突审计包、账号别名排序/删除、只读/提案型 MCP stdio 封装与 Chrome Web Store 材料。详见 [v0.5 PRD](docs/prd/iteration-v0.5.md) 与 [v0.4 PRD](docs/prd/iteration-v0.4.md)。

## 安装与日常使用

1. Chrome 116+ → `chrome://extensions` → 开发者模式 → 加载已解压扩展 → 选择 `extension/`；或 `npm run package` 后解压 `dist/social-publish-assistant-0.6.0.zip` 加载（15 个白名单文件，源码 ZIP 不是 CRX）。
2. 升级保留原加载路径，在扩展卡片 Reload，关闭重开侧栏，核对 **0.6.0**；本地 schema 仍为 v4，v1/v3 首次读写原子迁移并分别保留 `migrationBackupV1` / `migrationBackupV3`。
3. **保持旧 XHS Bridge 停用但不要卸载，不运行旧 CLI。** 新插件独立真机填表、本人发布、精确 ID 回读与所需工作流覆盖且用户同意后，才允许手动移除旧桥。
4. 设置 → 连接小红书：仅由本人点击请求 `https://creator.xiaohongshu.com/*`，已有权限不重复请求。先手动登录并打开空白普通图文页；唯一安全页自动选，多个安全页明确选择；旧内容、旧图、update / 未知参数页拒绝写入。
5. 本人确认当前昵称，可填中文别名；自动生成内部 UUID。个人确认不是平台认证；可见稳定 ID 时可严格绑定，不自动降级。可调整别名顺序；被任务或归档引用的配置不可删除。
6. 新建稿件选择常用账号 → 选图 → 检查并预览 → 一屏核对账号、标题、完整正文、图片 → **确认并填入（只填入，不发布）**。
7. 填完前往创作中心，人工检查排版后由用户手动发布。打开目标账号管理页，点击“我已操作，检查结果（只读一次）”；没有唯一精确标题、24 位 ID、显式状态即保持未知，不重发。按精确 ID 核对后保存人工回执。

每篇仍重新检查精确 tab / URL / revision / 昵称与稳定 ID 或本人声明；浏览器重启后登录上下文不明须重新确认账号。权限拒绝或撤销时人工复制仍可用。

## 恢复、归档与备份

- 副作用前持久化唯一执行尝试；同账号锁由单 worker 串行保存。重复点击、多窗口、worker 中断或重复 AI 调用均不能发起第二次可能写入的执行；本地锁不约束外部工具与人工竞写。
- 明确由适配器返回“未产生副作用”的失败可重新检查；上传后报错、超时或无法确认注入结果按未知处理，不重复上传。错误分“发生什么 / 有没有可能写入 / 现在能做什么”。
- 恢复冲突隔离为 `submission_unknown` 并保留双方记录；可一键三选一：确认未发布恢复草稿（固定声明 + ≥10 字依据）、记录为已发布人工回执（固定声明 + 合法 HTTPS 链接）、归档留证不再发送。
- 完成且有人工回执的任务可归档；队列上限 100、归档 500、待确认任务包 5，每任务日志 500；没有自动删帖或自动清理记录。
- 恢复前先显示只读预检摘要；真正恢复按 ID 合并，现有未知/已发锁不被草稿覆盖，冲突保留双方证据；备份格式 `format=social-publish-backup, version=1, state.version=4`。
- 归档摘要 JSON/CSV 不含正文；冲突审计包含完整双方记录、私稿与回执链接，请仅在本地保管。
- 测试模式仅单平台单测试任务，得到填入结果或未知即暂停；由本人处理测试帖后明确恢复。
- 图片二进制只在侧栏/worker 内存与执行消息中，不永久保存；刷新/重启请重新选图。委托媒体在 worker 重启或 10 分钟后失效。

## 本地 AI 桥（Orca / OpenCode / MCP）

```sh
python3 scripts/install_native_host.py        # 写入 Chrome Native Messaging 清单与本机 launcher
# 在 chrome://extensions 重新加载 0.6.0 扩展，打开一次侧栏，设置页确认“本地桥已连接”
node tools/spa-task.mjs ping
node tools/spa-task.mjs capabilities
node tools/spa-task.mjs build drafts.json --out package.json --tool opencode
node tools/spa-task.mjs validate package.json
node tools/spa-task.mjs propose package.json  # 纯文案任务包 → 待确认提案
node tools/spa-task.mjs proposals
node tools/spa-task.mjs summary
```

默认保持提案/只读。只有在用户明确授权当前小红书稿件与图片时，本地调用者才可通过 `node tools/spa-task.mjs request /absolute/path/request.json` 使用四个固定动作：

- `xhs.media.put` — 按序 base64 分块，单张 PNG/JPEG ≤5 MiB，仅暂存在 worker 内存。
- `xhs.draft.import` — 单个小红书任务包 + 匹配 `mediaId` + 明确 `authorization`。
- `xhs.draft.preview` — 对精确创作中心编辑器只读检查，返回完整私稿预览与媒体供核对。
- `xhs.draft.fill` — 原样回传 preview；一次性许可，只填入，返回 `intent=filled_not_published` 的表单 observation。

`authorization` 精确为 `{intent:"fill_only", scope:"single_xhs_draft", userInstruction:"..."}`。账号配置必须已由本人在侧栏声明；任何既有锁不会清除。许可失效/未知结果不可重试，tab/URL/媒体/revision 变化均拒绝。预览回复包含私稿正文与绑定身份，只在本地保管。精确字段、限制与证据规则见 [协议](docs/protocol/agent-protocol-v1.md) 与 [SKILL.md](skills/social-publish-assistant/SKILL.md)。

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
- 发布包：`dist/social-publish-assistant-0.6.0.zip`（15 个扩展文件，可加载/上传商店）；`dist/social-publish-assistant-0.6.0-bridge.zip`（本地桥组件 + 安装说明；解压后用 `--extension-id` 指向已加载扩展 ID）。
- Chrome Web Store 提交材料见 [store/listing.md](store/listing.md)；提交与最终审核由用户操作，规则以 Google 实际要求为准。

## 权限与隐私

`manifest.permissions` 精确为 `storage / sidePanel / clipboardWrite / scripting / nativeMessaging`，可选 `https://creator.xiaohongshu.com/*`；无 `host_permissions`、`content_scripts`、`externally_connectable`、`web_accessible_resources`；CSP `script-src 'self'; object-src 'none'; connect-src 'none'`。固定 DOM 函数仅顶层 isolated world，inspect / fill / readback / health 白名单；health 零写入。无 cookies、密码、debugger、webRequest、任意代码执行接口、反检测、平台 API、外部消息、全域监控。观察仅限当前已打开页面，由侧栏本人操作触发，或在明确委托下由本地调用者使用固定 `xhs.draft.preview` / `xhs.draft.fill` 动作对已有本人声明账号执行；不持续轮询、不全账号扫描。

`chrome.storage.local` 不是加密保险箱。备份、完整结果包、归档摘要、冲突审计与委托预览包含私稿、账号或回执链接，请本地保管。默认脱敏诊断与脱敏结果包不含正文、身份、URL 或图片。新稿 JSON 最多 512000 字节；恢复最多 5MB。详见 [隐私政策](docs/privacy.html)。

## 验证

```sh
export TMPDIR=/your/scratch
export CHROME_BIN='/path/to/chrome-for-testing'   # 真实浏览器测试必需，缺失时失败而非跳过
export PATH="/path/with/playwright/python/bin:$PATH"   # python3 需能 import playwright
npm test
npm run check
npm run package
# 浏览器 smoke；全部 HTTPS 阻断
python3 scripts/browser_smoke.py
python3 scripts/xhs_browser_smoke.py
python3 scripts/v04_browser_smoke.py
python3 scripts/v05_browser_smoke.py
python3 scripts/agent_fill_smoke.py
# 原生桥端到端（需先运行 install_native_host.py）
python3 scripts/native_bridge_smoke.py
```

Node 18+、Python3；测试/smoke 还需 Python Playwright 与 Chrome for Testing。v0.6.0 通过 Node 回归（**99 项**）、`npm run check`、v0.3/v0.4/v0.5 浏览器 smoke、委托 `agent_fill_smoke.py` 与 `history_retirement_smoke.py` fixture、原生桥端到端 smoke（含 MCP stdio）。真实浏览器回归包含 21 个媒体连续性场景与 18 个编辑器连续性场景。2026-12-21 在真实 Chrome 的小红书创作中心完成单图上传、标题正文填入与表单回读（未点击发布）；X 真实人工交接测试进行中。XHS smoke 仅在 scratch 副本预授予原单域 optional host，JS 原样；原生授权弹窗、桌面工具栏侧栏与真实账号委托填入仍须用户验收。

## 尚未实现（诚实边界）

- 小红书委托填入的真实账号/真机验收尚未完成；无论侧栏还是委托通道都不支持自动提交、视频、多图、长文或旧稿更新。
- 更多平台原生适配、云同步/团队协作、图片本地持久化、自动提交与平台 API 未纳入本期，需另行隐私与风险评估。
- Chrome Web Store 能否上架以实际规则与审核结果为准；`docs/privacy.html` 已部署到 GitHub Pages，隐私政策 URL 已写入 `store/listing.md`；当前未执行商店提交。
- 原创 MIT；[参考与许可证](docs/REFERENCES.md)。