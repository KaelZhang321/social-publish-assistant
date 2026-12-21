# 实跑测试结果

## 公开发布前复验

- 再次执行 `npm test`：17 passed，0 failed，0 skipped；`npm run check` 与 `npm run package` 均通过，ZIP 恰为六个 allowlist 文件。
- Python AST 语法检查通过；修改临时目录策略后重跑真实 MV3 浏览器测试，Chrome for Testing 148.0.7778.96 PASS，未访问平台、未登录、未发布。
- 静态说明页在真实浏览器以 1440 / 768 / 390 CSS 像素宽度加载：页面级无横向溢出，五平台矩阵完整，页内锚点有效，无 pageerror。窄屏矩阵在独立区域横向滚动。这是本地页面 DOM / 布局检查，不是生产 URL 验证，也未做人工截图视觉验收。
- 测试脚本最初误将两个合法的“安装”锚点断言为一个；修正为检查所有锚点目标存在后通过，页面无需修改。
- 发布审计不读取 .env；源码及文档中的本机私人用户路径已移除。打包产物、用户导入数据、缓存和凭据路径不提交。

以下为首次实现阶段记录，覆盖项在本次浏览器复验中再次通过。

## 环境与结果

- Node v24.22.3、npm 11.19.1、macOS；无项目 npm 依赖。
- `npm test`：17 passed，0 failed，0 skipped。
- `npm run check`：extension/core.js、sidepanel.js、worker.js、scripts/check.js、tests/core.test.js 语法通过，manifest JSON 通过。
- `npm run package`：成功生成 dist/social-publish-assistant-0.1.0.zip，读取 ZIP 校验完整性与严格 allowlist，恰为 6 个扩展源码文件。
- `python3 scripts/browser_smoke.py`：Chrome for Testing **148.0.7778.96**，真实加载 unpacked MV3 与 service worker，PASS。扩展 ID aifmdgeiihoekifhikcbjnoinpkmoafm（取决于本机加载路径，不是商店 ID）。

## Node 覆盖

状态流转、非法导入与原型污染防护、规范字段 pick、精确去重、批次原子性、数量与文本限制、平台账号格式、平台/账号/revision 确认绑定、改稿失效、改稿重复阻断、单账号 active 锁、不同平台/账号并行、未知阻断、明确未发布声明与对账日志、五平台回执 URL、恶意主机/协议/路径/端口/账号拒绝、人工回执终态、预检、20 次并发导入去重、拒绝后队列恢复、并发 handoff 唯一成功、重建 store 持久化、manifest 最小权限与危险源码 API 静态门禁。

## 真实浏览器通过项

1. MV3 worker 实际加载。
2. 手写合成任务。
3. 按钮复制后读取系统剪贴板，正文完全一致（剪贴板内容为合成测试文本）。
4. 改稿增加 revision 并失效确认。
5. 人工交接。
6. 未知状态阻断再次交接。
7. 页面重载后未知状态持久保留。
8. 显式未发布核查声明、依据与账号对账，退回草稿重新确认。
9. 合成 URL 的人工未核验回执记录（不是实际发布，未访问该 URL）。
10. 文件 JSON 导入与跨已记录任务去重。
11. HTML 字符串以纯文本显示，没有生成 img DOM。
12. 两个扩展页面读取同一持久队列，10 次并发消息导入仅产生一个任务。
13. 测试期间无平台 HTTPS 请求（测试侧阻断），无 pageerror。

历史测试使用独立临时 profile，测试完成自动清理；浏览器安装缓存不在项目或发布包内，未关闭/复用日常 Chrome。当前脚本优先采用已存在的 TMPDIR，否则采用系统 tempfile 默认目录。

## 遇到的问题与修复

- 初试 /Applications/Google Chrome.app 未出现扩展 worker。改用 scratch 内下载的 Chrome for Testing，通过真实扩展加载，未修改日常浏览器。
- Playwright wait_for_function 使用字符串表达式触发 MV3 CSP unsafe-eval 阻断。改为函数表达式，未放宽扩展 CSP。

复现命令（需先自行安装兼容浏览器，替换可执行文件路径）：

```sh
CHROME_BIN='/path/to/chrome-for-testing' python3 scripts/browser_smoke.py
```

## 未验证与限制

测试直接打开真实 chrome-extension://…/sidepanel.html，未验证桌面工具栏点击展开侧栏的视觉布局。未联网平台、未登录账号、未检测编辑器页面变更、未测试真实发帖（设计禁止自动发布）。小红书/公众号 URL 无账号信息，不能实现远端账号归属验证；仅有人工声明且 UI 明示未核验。本记录中的浏览器结果为首次实现阶段的历史实跑，不代表公开站点部署验证。项目原创代码与文档现采用 MIT。
