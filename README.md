# 社媒发布助手 v0.1.0

无依赖 Chrome Manifest V3 中文侧栏扩展。**只做本地队列、文案预检、人工交接与人工回执，不自动发帖。**

[中文说明页](https://kaelzhang321.github.io/social-publish-assistant/) · [GitHub](https://github.com/KaelZhang321/social-publish-assistant) · [下载源码 ZIP](https://github.com/KaelZhang321/social-publish-assistant/archive/refs/heads/main.zip) · [MIT 许可证](LICENSE)

## 能力矩阵

| 平台 / 标识 | 本地预检 | 人工交接入口 | API / 自动提交 | 人工回执 |
| --- | --- | --- | --- | --- |
| X `x` | 保守加权 ≤280，不估算链接缩短 | compose/post | 均未连接 / 不支持 | x.com 路径账号匹配 |
| 微博 `weibo` | 正文 ≤2000 字 | 首页，自行进入编辑器 | 均未连接 / 不支持 | weibo.com 路径数字 UID 匹配 |
| 小红书 `xhs` | 必填标题 ≤20 字，正文 ≤1000 字 | 创作入口 | 均未连接 / 不支持；XHS Bridge 未集成 | explore 长链，URL 无账号，归属靠人工声明 |
| 微信公众号 `wechat` | 必填标题 | 公众平台，自行进入编辑器 | 均未连接 / 不支持 | /s/ 长路径，URL 无账号，归属靠人工声明 |
| Substack `substack` | 必填标题 | home，自行进入编辑器 | 均未连接 / 不支持 | publication 子域名匹配 |

所有平台仅做人工交接，回执均未远端核验。项目不提供反检测或“防封”，**不能保证不封号、审核通过或平台实时规则兼容**。请遵守各平台规则。

## 安装

先下载并解压上方源码 ZIP，或运行 `git clone https://github.com/KaelZhang321/social-publish-assistant.git`。无需构建，未发布 Chrome 商店版本。源码 ZIP 不是 CRX，不能直接拖入安装。

1. Chrome 116+ 打开 `chrome://extensions`，开启开发者模式。
2. 点击“加载已解压的扩展程序”，选择本项目 **`extension/`** 目录（不是项目根目录）。或先解压 `dist/social-publish-assistant-0.1.0.zip`，选择解压目录。
3. 固定扩展图标，点击打开侧栏。首次没有任何任务；可导入 `examples/tasks.example.json`（完全合成，不是真实账号）。

## 使用

1. 新建或导入 JSON 数组，每项只接受 `platform/account/title/body`；状态、确认、远端回执等导入字段均丢弃。平台：`x/weibo/xhs/wechat/substack`。
2. 账号不含 @：X 填 handle；微博填数字 UID；Substack 填 publication 子域名；小红书/公众号填你自行约定且稳定的 ASCII 账号 ID。
3. 逐条检查文案，勾选包含平台、账号和稿件版本的确认框，再点击“确认此版本”。改标题、正文、账号或平台都会增加版本、清除确认。
4. 点击“开始人工交接”锁定该平台账号；点击“打开平台入口”只打开固定地址，绝不带稿件参数。微博、公众号、Substack 是固定后台/首页入口，需自行进入编辑器。
5. 复制标题/正文，在平台自行登录、核对当前账号、粘贴、检查格式、手动提交。扩展**不能知道登录了谁、有没有提交成功**。
6. 提交结果不确定时标记“提交状态未知”，不可再次交接。只有核查确认未发布，填写完整声明、重复账号和至少 10 字依据后，才能对账退回草稿；对账保留日志并要求重新确认。
7. 确实发布后，人工核对远端账号和正文，填写完整作品 URL、重复账号并声明人工核对，保存回执。显示“用户记录已发布（未远端核验）”，不是 verified。

## 数据与安全边界

- 仅申请 `storage/sidePanel/clipboardWrite`，无 host_permissions/cookies/scripting/tabs 权限，无内容脚本、DOM 注入、自动点击、反检测、网络拦截、外部消息入口或本地服务器。
- 唯一写入者为 service worker，串行读取→状态转换→持久化→回执，避免多个侧栏丢更新。每个平台+账号最多一个 handed_off/submission_unknown 任务。存储异常不会报成功。
- `chrome.storage.local` 不是加密保险箱。禁止导入密码、cookie、API key 或私人身份材料。卸载扩展会丢失队列；提供手动导出审计备份，但 v1 **不支持恢复导入**，以免把旧回执当成新任务重发。
- 最多 100 个任务，导入文件最多 512000 字节，正文最多 20000 字，标题最多 200 字，每任务日志最多 500 条。达到容量时停止新建；v1 暂无删除/归档，避免误清未知任务。浏览器存储配额可能更早耗尽，错误会显示在侧栏。
- 去重为平台+规范账号+标题+正文的精确匹配（首尾空白移除），不做语义去重。已发布任务保持不可编辑；不会因此自动删除。
- 回执严格校验 HTTPS hostname/path；X/微博/Substack 还校验 URL 中的账号。小红书/公众号分享 URL **不含账号，无法从 URL 核验归属**，只能重复输入账号并作人工声明；所有平台均不联网核验。拒绝短链、HTTP、自定义域名、额外端口及重定向形式；并不证明 URL 真实存在。
- X 使用保守的本地加权上限（ASCII 1，其余 2，≤280），不是官方 twitter-text 算法，不支持长帖或 URL 缩短估算；小红书标题≤20/正文≤1000，微博本地≤2000，公众号/Substack要求标题。仅为本地文本门槛，不保证平台实时规则、审核通过或媒体完整性。
- 无图片/视频上传、排期、富文本转换、线程发布、API 连接、自动登录、跨设备同步。请人工处理格式和媒体。
- zip 严格只包含 6 个扩展源码文件，不包含导入稿件、缓存、测试数据或备份。

## 开发与验证

Node 18+、Python 3，无 npm 依赖：

```sh
npm test
npm run check
npm run package
```

可选真实浏览器测试依赖本机 Python Playwright 与支持扩展加载的 Chromium / Chrome for Testing，不使用你的日常 Chrome profile。临时 profile 优先使用已存在的 TMPDIR，否则使用系统 tempfile 默认目录，退出自动删除；测试只用合成稿件和合成回执，阻断 HTTPS 平台请求。

```sh
CHROME_BIN='/path/to/Google Chrome for Testing' python3 scripts/browser_smoke.py
```

本机常规 Chrome 未产生扩展 worker（扩展命令行加载受版本限制）；改用隔离 Chrome for Testing 148.0.7778.96 已通过真实 unpacked MV3 页面与 worker 测试。测试直接访问 sidepanel.html，未验桌面工具栏点击展开侧栏的视觉行为，未登录任何平台、未验证平台编辑器兼容性、未发布帖子。实测详情见 `docs/TEST-RESULTS.md`。

## 路线图（未实现，不是承诺）

- 在不清除未知任务的前提下设计归档与删除。
- 评估安全的备份恢复与更完整的文本计数。
- 补充真实桌面侧栏交互与无障碍测试。
- 评估媒体清单、官方授权 API 适配器与 XHS Bridge；当前均未集成，远端提交需另行权限与安全设计。

## 目录与贡献

`extension/` 为六文件扩展；`tests/` 为离线测试；`scripts/` 为检查、打包和可选浏览器测试；`examples/` 仅放合成任务；`docs/` 为无需构建的 GitHub Pages 说明页与测试/参考文档。不要将真实导入稿件放进 examples 或提交到仓库。

本项目原创代码与文档以 [MIT](LICENSE) 发布。第三方项目仅作参考、未复制实现；它们的许可证不由本项目重新授权，详见 [参考与许可边界](docs/REFERENCES.md)。`package.private=true` 仅防止误发布 npm，不表示 GitHub 仓库私有。

欢迎使用合成内容提交 Issue 或 PR。请勿公开私稿、账号凭据、cookie、令牌、真实备份或含私人数据的截图。剪贴板与导出文件也可能包含私稿，请妥善保管；本地锁无法阻止扩展外人工重复发帖。
