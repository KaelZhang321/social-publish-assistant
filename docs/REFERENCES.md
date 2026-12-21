# 参考与许可证边界

开发前由父任务完成 GitHub 查证，本项目实现未复制第三方代码。

- GoogleChrome/chrome-extensions-samples — Apache-2.0。已读 `functional-samples/cookbook.sidepanel-global/manifest.json` 与 `service-worker.js`，用于核对 `side_panel.default_path` 与 `sidePanel.setPanelBehavior({openPanelOnActionClick:true})` 的官方模式。https://github.com/GoogleChrome/chrome-extensions-samples/tree/main/functional-samples/cookbook.sidepanel-global
- markrussinovich/Polypost — MIT。仅阅读 package.json，参考多平台预览产品思路，未复制实现。https://github.com/markrussinovich/Polypost
- wxt-dev/wxt — MIT。仅查仓库元信息，未引入依赖。https://github.com/wxt-dev/wxt
- huyanxius/MultiPublish — GitHub license=null、LICENSE 返回 404。不得复制代码，本项目未使用。https://github.com/huyanxius/MultiPublish

官方 API 文档（便于复核，不代表浏览器会校验当前登录平台账号）：
- https://developer.chrome.com/docs/extensions/reference/api/sidePanel
- https://developer.chrome.com/docs/extensions/reference/api/tabs （固定入口创建，以及用户授予创作中心 host 后枚举/核对精确 tab；无广泛 tabs 权限）
- https://developer.chrome.com/docs/extensions/reference/api/storage

## v0.2.0 原生小红书适配参考

先读取本机旧 autoclaw-cc/xiaohongshu-skills 的根 LICENSE（MIT，Copyright (c) 2026 Auto-Claw-CC），再在 extension 目录检索账号/上传选择器定位。只查看匹配行，没有复制旧桥的实现；xhs-dom.js / xhs-contract.js 为本项目新写。没有引入旧桥 cookie、debugger、webRequest、网络监听、WebSocket、任意 evaluate 或反检测代码。新插件不是旧 CLI/桥协议的兼容实现。

- https://developer.chrome.com/docs/extensions/reference/api/scripting — 固定函数、ISOLATED 世界、顶层 frame。
- https://developer.chrome.com/docs/extensions/reference/api/permissions — 用户主动申请唯一可选创作中心域。

本项目原创代码与文档使用根目录 LICENSE 所载 MIT 许可证；package.private=true 仅避免误发 npm，不代表 GitHub 私有。上述项目仅作设计或 API 用法参考，未复制第三方实现，不将第三方代码重新授权为本项目 MIT。若未来引入第三方代码，须另行核对准确版本、保留其版权与许可证声明，不能仅凭本页推断复制权限。引用的商标和平台名称归各自权利人所有，项目不隶属于这些平台。


## v0.4.0 GitHub 同类项目调研（2026-12-21）

开发前检索 GitHub 与公开评述，仅作产品设计与边界参考，未复制第三方代码；以下部分链接为检索返回的项目评述/目录页（GitHub 匿名 API 后续触发 rate limit）。

- `dreammis/social-auto-upload` — 浏览器自动化多平台上传，Playwright/Patchright、扫码/cookie 登录、定时与 agent skills。借鉴平台适配器分层与 CLI 观念；明确不采用 cookie 持久化、自动提交、反检测与无人定时发布。
  - https://topgit.dev/vi/repo/dreammis/social-auto-upload
  - https://blog.mushroom.cv/blog/social-auto-upload-multi-platform-publishing-guide/
  - https://leo814.github.io/social-auto-upload-playbook/
  - https://36aidianping.com/note-detail/3568010593724486
- `xpzouying/xiaohongshu-mcp` — 小红书 MCP（Go + 浏览器自动化，发布/互动/状态查询）。借鉴发布前账号健康检查、幂等与窄工具面；不采用登录态持久化与自动发布/评论。
- `gitroomhq/postiz-app`（Postiz）— 自托管多平台调度，provider 能力接口、持久工作流、Agent CLI/MCP；借鉴统一平台规则卡、AI 提案后人工批准、状态机处理未知。
  - https://postiz.com/
  - https://www.codeline.co/thoughts/repo-review/2025/postiz-open-source-social-media-scheduler
- LobeHub MCP 目录 `bin0o0o0/social_media_pubulish_mcp` — 可见浏览器、小红书只建草稿、不绕过验证码；借鉴能力矩阵与草稿优先边界。
  - https://lobehub.com/mcp/bin0o0o0-social_media_pubulish_mcp
- `ai-browser-mcp` — 扩展 + 本地 MCP，副作用动作需确认，扩展不申请 cookies；借鉴本地桥最小权限、白名单、审计与用户确认；不采用 localhost TCP，改用 Native Messaging + 用户私有 Unix Socket。
  - https://pypi.org/project/ai-browser-mcp/
- 其他检索候选但未采用为主参考：`Panniantong/Agent-Reach`、`yikart/AiToEarn`、`ZJU-REAL/Easel`、`DevilJie/QianFan-Sync`、`wanghaisheng/easy-uploader`。

Chrome Native Messaging 参考（实现核对）：
- https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging
- https://developer.chrome.com/docs/extensions/reference/api/runtime#method-connectNative

## v0.5.0 补充参考（2026-12-21）

MCP stdio 封装与只读/提案工具面：
- https://modelcontextprotocol.io/specification/2025-06-18/basic/transports — stdio 传输与 JSON-RPC 消息格式。
- https://modelcontextprotocol.io/specification/2025-06-18/server/tools — `tools/list` / `tools/call`、`isError` 与 `structuredContent` 约定。
- https://github.com/modelcontextprotocol/servers — 社区 MCP 服务实现形态参考；未引入其任何依赖或代码，`tools/spa-mcp.mjs` 为零依赖自写实现。

Chrome Web Store 材料与隐私：
- https://developer.chrome.com/docs/webstore/best-listing — 商品文案与截图规范（1280×800 / 640×400）。
- https://developer.chrome.com/docs/webstore/cws-dashboard-privacy — 隐私实践问卷与单一用途声明。
- https://developer.chrome.com/docs/webstore/program-policies/limited-use — Limited Use 与权限最小化要求。

商店截图与图标为本地脚本生成的原创素材（`scripts/make_icons.py`、`scripts/capture_store_screens.py`、`scripts/compose_store_screens.py`），未使用第三方图标或平台官方标识；截图展示的示例账号/内容为合成数据。
