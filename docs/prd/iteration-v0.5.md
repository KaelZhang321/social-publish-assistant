# v0.5.0 迭代 PRD：剩余 P1 收口、玄夜黑金 UI 与 MCP 封装

日期：2026-12-21　基线：v0.4.0（git 基线 `b9a2419`，改动未提交）

## 1. 背景与目标

用户评审 v0.4.0 后提出两项明确要求：

1. “检查 PRD 还有哪些未完成的开发任务”——v0.4 PRD §9 的 P1 遗留项（适配健康、错误码、回执预检、恢复预检、归档摘要导出、账号排序/删除、冲突审计包）尚未开发。
2. “目前的样式还是太难看了”——v0.4 的浅色专业工具风与一次浅色刷新均未达到预期，需要真正重做视觉体系，而不是换主题色。

v0.5.0 的目标：在不放宽任何权限、不引入网络/平台 API、不读取 Cookie/密码、不自动提交的前提下，完成全部 P1 遗留项，交付默认深色黑金工作台、只读/提案型 MCP 封装与 Chrome Web Store 上架材料。

## 2. 范围与交付状态

| 项 | 内容 | 状态 | 主要证据 |
| --- | --- | --- | --- |
| UI-v5 | 默认玄夜黑金深色 + 可切浅色并持久化；品牌标识、信息层级、卡片、按钮、输入、标签、进度、证据、冲突、健康、恢复预检、错误码表全量重做 | 已完成 | `extension/style.css`、`sidepanel.html/js`、`v05_browser_smoke.py`、`store/screenshots/*` |
| A1-健康 | `xhs_dom` 新增 `action:'health'` 零写入检查；worker `xhs_health` 只读遍历标签页 | 已完成 | `xhs-dom.js`、`worker.js`、`xhs_browser_smoke.py` 真实 fixture 健康检查 |
| A1-错误码 | `ERROR_CODES` 12 项固定表 + `errorCodeFor`；诊断/结果包/桥/界面统一 | 已完成 | `tests/v05.test.js`、设置页错误码表 |
| A2-预检 | 回执输入即时只读预检 `previewReceipt`；恢复前只读预检 `previewRestore` + UI 取消/确认 | 已完成 | Node + 浏览器 smoke |
| A3-导出 | 归档摘要 JSON / CSV（无正文、BOM、公式注入防护）；冲突审计包（双方记录/日志/回执） | 已完成 | Node + 浏览器下载测试 |
| A4-账号 | 账号别名上移/下移；仅未被任何任务或归档引用的配置可删除 | 已完成 | Node + 浏览器 smoke |
| MCP | 零依赖 `tools/spa-mcp.mjs` stdio 封装，仅 5 个只读/提案工具 | 已完成 | Node MCP 协议测试 + 原生桥端到端 smoke |
| 商店 | 128 图标、1280×800 截图 3 张、listing/权限/远程代码/隐私/审核说明 | 材料完成，未提交 | `store/`；隐私页已部署到 GitHub Pages（2026-12-21 返回 200） |
| 真机适配 | 真实小红书创作中心单图上传、标题正文填入、表单回读；懒加载/上传控件变化/ProseMirror 写入/`reconcile_uploaded` 现场核对归档 | 真机通过（未发布） | `docs/TEST-RESULTS.md` 真机验证记录；`xhs-dom-2` |
| 发布 | 同步 0.5.0、重新打包、重载本机 Chrome、确认桥连接 | 见 `docs/TEST-RESULTS.md` 与本轮交付说明 | 测试记录 |

## 3. 设计

### 3.1 视觉系统：玄夜黑金

- **默认深色**：`html[data-theme="dark"]` 与 CSS 变量；背景 `#07090e` 叠加香槟金与冷蓝径向微光；表面 `#111620` / `#161c28`；边框半透明白；文字暖象牙 `#f5f1e8`。
- **品牌强调**：香槟金 `#e8b764` → `#c88c32` 渐变主操作；金色圆形/方形徽记“发”；宋体标题字体栈（Songti SC / Noto Serif SC / Georgia）用于任务标题与数字展示，正文使用系统无衬线。
- **信息层级**：粘性玻璃顶栏（品牌 + 版本 + 主题切换 + 公告 + 概览 + 四标签）；区块标题金色短下划线；表单/设置卡片统一圆角 16、顶部高光与深阴影；任务卡顶部状态色线（金=待交接、橙=未知/冲突、绿=已记录）。
- **控件语言**：主按钮金色渐变深字；次按钮暗色玻璃；危险按钮红色描边；输入框深色凹面 + 金色焦点环；文件上传区金色虚线 + 图标；标签胶囊；进度步骤；证据网格；健康检查格子；恢复预检格子；错误码行。
- **浅色主题**：`html[data-theme="light"]` 覆盖全部变量（暖象牙底 + 棕金强调），通过 `#theme-toggle` 切换并写入 `localStorage['spa-theme']`，默认 dark。
- **可访问性与性能**：保留 `aria-*`、`:focus-visible`、`prefers-reduced-motion`；仅 CSS 过渡，无动画库；保留未变化卡片节点不重绘；320px 四视图无横向溢出。

### 3.2 核心契约

- `APP_VERSION = '0.5.0'`；`ADAPTER_VERSION = 'xhs-dom-2'`；storage schema 仍为 v4。
- `ERROR_CODES`：`PERMISSION_REQUIRED / LOGIN_REQUIRED / RISK_PROMPT / UNSUPPORTED_PAGE / PAGE_NOT_EMPTY / MEDIA_BASELINE_CHANGED / PAGE_CHANGED / UNKNOWN_KEEP_LOCK / RECEIPT_INVALID / RESTORE_CONFLICT / PRECHECK_FAILED / RESULT_UNKNOWN`。
- `previewReceipt(task, raw, account) -> {ok, code, normalized?, message}`：只读，不调用 reducer。
- `previewRestore(current, backup) -> {ok? counts{newTasks,newArchives,unchanged,keptLocalDrafts,conflicts,movedToArchive,newProfiles}, conflicts[], capacity{tasksAfter,archivesAfter}, warnings[], backupVersion}`：只读；真正恢复仍由 `reduce({type:'restore'})` 执行。
- `exportArchiveSummary(state)`：`format='social-publish-archive-summary', version=1`，字段 `rows/count/generatedAt`，不含 `body`；`archiveSummaryCsv(state)` 带 UTF-8 BOM，所有字段引号转义，对 `= + - @` 开头单元格前置 `'`。
- `exportConflictAudit(state)`：`format='social-publish-conflict-audit', version=1`，导出活动与归档中带 `restoreConflict`/`conflictResolution` 的任务双方记录、日志、回执与处理结果。
- reducer 新增：`profile_move {id, direction: ±1}`、`profile_delete {id}`（存在任何任务或归档引用即拒绝）；worker 命令白名单同步放行。
- 诊断、结果包、`agentSummary`、桥响应增加 `adapterVersion`；`capabilities` 与诊断增加 `errorCodes`；运行期错误回复带固定 `code` 与 `next`。

### 3.3 适配健康只读检查

- `xhsDOM` 的 `health` 分支在任何写入/点击逻辑前返回：URL、page（editor/manager/unsupported）、supported、riskPrompt/riskSelectors、loginPrompt、identity（仅可见昵称与稳定 ID）、bindingRequired、editorEmpty/editorContent、unknownParams、selectorHits（title/body/image/file/managerCards）、`adapterVersion`。
- worker `handleHealth()`：未授权直接返回 `PERMISSION_REQUIRED`；已授权遍历 `chrome.tabs.query({url: XHS_ORIGIN})`，不新建标签、不激活、不注入非 XHS 页面；汇总逐页 warnings 与 `platformDomChangePossible`。
- `xhs_health` 仅限扩展侧栏消息，不加入外部桥白名单。

### 3.4 MCP stdio 封装

- `tools/spa-mcp.mjs`：JSON-RPC 2.0 over newline-delimited stdio；支持 `initialize`、`notifications/initialized`、`ping`、`tools/list`、`tools/call`；协议版本回显客户端（默认 `2025-06-18`）。
- 工具：`spa_capabilities`、`spa_list_proposals`、`spa_read_summary`、`spa_validate_package`（本地校验）、`spa_propose_package`（本地预检 → 拒绝含图 → 复用桥 `task.package.propose`）。
- 不暴露导入、确认、填入、回执、恢复、归档、冲突处理；错误统一 `{ok:false, code, problem}` 并置 MCP `isError`。
- `SPA_BRIDGE_DIR` 可覆盖 host/CLI/MCP 运行时目录，用于隔离测试；默认路径不变。

## 4. 验收与测试结果

- Node：`npm test` 71/71（v0.5 新增 `tests/v05.test.js` 8 项，以及 `tests/xhs.test.js` 1 项“上传未知后现场核对归档并解除账号锁”回归）。
- 静态：`npm run check` 通过（精确权限、CSP、0.5.0 版本、全部 JS 语法）。
- 浏览器（Chrome for Testing 148，全部 HTTPS 阻断）：
  - `browser_smoke.py` PASS（基础流程、局部冲突、320px、零请求/错误）。
  - `xhs_browser_smoke.py` PASS（含真实 fixture 编辑器健康检查：`adapterVersion: xhs-dom-2`、无警告、零写入）。
  - `v04_browser_smoke.py` PASS（任务包+图片、冲突 UI、历史分页、四视图 320px）。
  - `v05_browser_smoke.py` PASS（回执即时预检、恢复预检取消/确认、账号排序/删除、健康无权限提示、错误码表、归档 JSON/CSV 下载、冲突审计导出、主题切换持久化、320px）。
  - `native_bridge_smoke.py` PASS（CLI + 桥 + 隔离 socket + MCP stdio 只读/提案、脱敏断言、零 HTTPS/错误）。
- 详细命令、输出与截图见 `docs/TEST-RESULTS.md` 与 `store/screenshots/`。

## 5. 非目标与风险边界

- 不自动提交、不连接平台 API、不读取 Cookie/密码、不放宽权限或 CSP；不引入网络请求。
- 不实现 P2 的更多平台原生适配、云同步/团队、图片持久化；这些需另行隐私与风险评估。
- 小红书真机单图上传、标题正文填入、表单回读已于 2026-12-21 通过；“fixture 通过”不等于所有账号/网络环境兼容，仍需人工检查并手动发布，UI 与 README 均如实标注实验状态。
- 归档摘要不含正文但仍含账号/标题/回执链接/备注/标签；冲突审计含完整私稿与链接，导出前需二次确认并仅本地保管。
- Chrome Web Store 提交动作与隐私页公网部署由用户操作；能否上架与审核结论以 Google 实际规则为准。
- 真机适配修复与文档更新待本次提交并推送；站点静态页同步后由 GitHub Pages 自动构建。

## 6. 后续待办

1. 用户决定是否提交 Chrome Web Store；隐私页已部署。
2. 真机小红书已通过单图上传、标题正文填入与表单回读；用户检查当前测试稿后决定保留/删除，手动发布与发布回执仍由用户操作。
3. 如需 P2：另行评审更多平台原生适配、云同步/团队、图片持久化；继续坚持最小权限与用户手势确认。
