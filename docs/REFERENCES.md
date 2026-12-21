# 参考与许可证边界

开发前由父任务完成 GitHub 查证，本项目实现未复制第三方代码。

- GoogleChrome/chrome-extensions-samples — Apache-2.0。已读 `functional-samples/cookbook.sidepanel-global/manifest.json` 与 `service-worker.js`，用于核对 `side_panel.default_path` 与 `sidePanel.setPanelBehavior({openPanelOnActionClick:true})` 的官方模式。https://github.com/GoogleChrome/chrome-extensions-samples/tree/main/functional-samples/cookbook.sidepanel-global
- markrussinovich/Polypost — MIT。仅阅读 package.json，参考多平台预览产品思路，未复制实现。https://github.com/markrussinovich/Polypost
- wxt-dev/wxt — MIT。仅查仓库元信息，未引入依赖。https://github.com/wxt-dev/wxt
- huyanxius/MultiPublish — GitHub license=null、LICENSE 返回 404。不得复制代码，本项目未使用。https://github.com/huyanxius/MultiPublish

官方 API 文档（便于复核，不代表浏览器会校验当前登录平台账号）：
- https://developer.chrome.com/docs/extensions/reference/api/sidePanel
- https://developer.chrome.com/docs/extensions/reference/api/tabs （创建标签页无需广泛 tabs 权限；本项目只传固定入口 URL）
- https://developer.chrome.com/docs/extensions/reference/api/storage

本项目原创代码与文档使用根目录 LICENSE 所载 MIT 许可证；package.private=true 仅避免误发 npm，不代表 GitHub 私有。上述项目仅作设计或 API 用法参考，未复制第三方实现，不将第三方代码重新授权为本项目 MIT。若未来引入第三方代码，须另行核对准确版本、保留其版权与许可证声明，不能仅凭本页推断复制权限。引用的商标和平台名称归各自权利人所有，项目不隶属于这些平台。
