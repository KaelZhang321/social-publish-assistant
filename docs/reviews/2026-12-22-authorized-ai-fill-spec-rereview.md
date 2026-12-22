# 2026-12-22 受限 AI 填表：独立规格复审

## 结论：SPEC_PASS

初审 S1 / P1（个人别名跨 UUID 绕过未知锁）与 S2 / P1（同授权重新 preview 改绑目标）在当前工作树中均已关闭。复审未发现这两项修复或新增四动作授权路径的规格阻断。**此结论只允许进入独立质量审查，不是日常 Chrome 重载、真实填表或发布批准。**

本轮只读实现，新增此报告与 Hermes scratch 独立探针；未修改实现、正式测试或日常浏览器状态，未真实填表、未真实存储迁移、未 commit/push。

## 独立实跑证据

在 `/Users/kael/WorkSpaces/kael/04-其他项目/social-publish-assistant` 执行：

| 命令 | 实际结果 |
|---|---|
| `npm test` | 92 tests / 92 pass / 0 fail |
| `npm run check` | JS syntax、精确 manifest 权限、CSP、版本及 native host 检查通过 |
| `node --test tests/authorized-fill-blockers.test.js tests/agent-fill.test.js` | 21 tests / 21 pass / 0 fail |
| `node --test /Users/kael/.hermes/cache/scratch/spa-spec-rereview-probe.mjs` | 独立补充 7 tests / 7 pass / 0 fail |
| `TMPDIR=/Users/kael/.hermes/cache/scratch CHROME_BIN='<开发报告中已有 Chrome for Testing 可执行路径>' python3 scripts/agent_fill_smoke.py` | 真实 scratch MV3/native/socket/固定 DOM adapter，返回 `result: PASS` |
| `git diff --check` | 通过 |

以上是本复审实际结果，不转述开发自报。其余五份历史 smoke、package 本轮未重跑，不将其列作独立通过证据。

## S1 / P1：个人身份锁 —— 关闭

### 真实路径与代码

- `extension/core.js:334–337`：真实 `import_package` 与 `agent_import` 共用 `importPackage`；个人配置的 `platformAccountId` 现在为 `null`，本地 UUID 留在 `account/accountProfileId`。
- `core.js:101–123`：身份从任务及 restoreConflict 双方记录推导。personal bindingMode、personal evidence、显式 null stableId、无 stableId profile、以及等于 account/accountProfileId/已知 profile ID 的历史 fallback，均不当平台稳定身份。任一身份不明仍触发同平台保守锁。
- `core.js:816–839` 的 `agent_import` 在新草稿落盘前检查锁；`core.js:914–926` 的 `xhs_begin` 再次检查，覆盖普通 package 导入后手动确认/绑定的旁路。普通 package 可以暂存本地草稿，不等于获得第二次执行许可。
- `core.js:365–382,389–448,1042–1057`：读时推导身份，不为修复改写旧任务。迁移保留任务字段；恢复保留未知与冲突证据，store 在 migrationBackup 中保存原旧状态。

### 执行证据

1. 正式回归通过真实 createAgentFill media.put → draft.import 路径建首稿，覆盖 handed_off/submission_unknown × 新 null/历史 UUID × backup restore 共 8 场景；重建 store/controller 后，第二个人别名 agent import 拒绝，普通 package 的第二稿也不能 begin。原任务完整 deepEqual，不只是 status 相同。
2. 独立 scratch 探针补充 schema v3 / v4 × 活跃 / 归档未知记录共 4 场景，旧 platformAccountId 特意设为 local UUID。createStore 真正执行内存旧 schema 迁移/重建后，第二别名 agent import 全部拒绝，原整个 unknown task（含 attempt/log）不变；v3 的 migrationBackupV3 与原输入完整相同。全部仅合成内存存储。
3. 实跑 MV3 smoke 先经固定适配器完成合成首稿，再仅在 scratch profile seed 历史 UUID submission_unknown；CDP 真正 stopWorker，panel list 唤醒新 worker/store/controller。随后经 token-authenticated native socket 上传图片并请求第二别名 import，被账号锁拒绝；readback tasks 精确等于原 saved，第二页零上传。

结论：不依赖旧 controller 内存 permit 掩盖锁；跨 alias、store 重建、真实 MV3 worker stop/wake、旧 schema 和归档路径均有运行证据。没有以清 unknown、改 attempt/log 或迁移真实用户存储换取通过。

## S2 / P1：首次 preview 冻结 —— 关闭

### 真实路径与代码

- `extension/agent-fill.js:20–25`：每次 preview/fill 都重新读取任务/profile/session，比较完整 snapshot 与 draft/attempt 状态。
- `agent-fill.js:67–79`：首次成功 prepare 后再核对当前 snapshot，然后冻结 preview 和 snapshot。已有 preview 时精确比较 tabId 与原始 URL；不同目标拒绝，没有赋值覆盖；同目标返回 defensive clone，不重新 prepare。
- `agent-fill.js:81–87`：fill 必须等于完整冻结 preview，文案预检后先 consume，再调用原 guided fill。不存在 Agent 可调用的改绑/续签/强制重试接口。
- `extension/worker.js:86–101,143–170`：guided fill 重新 inspect 当前精确页面/身份及 snapshot；确认、绑定、begin 持久化 attempt 后才执行 upload/text。preview 的幂等读取不是页面仍然安全的证明，实际填入仍经过这些新鲜检查。

### 执行证据

1. 正式回归：A preview 后 B tab / A 不同精确 URL 全部拒绝；再次 A 请求与原 preview 相同，prepare 只调用一次。revision/media/profile 变化后不可通过重新 preview 刷新授权。
2. 独立 3 场景：修改 revision、仅改 media.name、仅改 profile.alias 后 preview 和 fill 均拒绝。将**合成内存测试状态**恢复原 snapshot 后，同目标返回原 preview 且 prepare 仍只有一次，证明拒绝未覆盖内部 preview。篡改已返回 preview.body 也不影响后续返回，验证 defensive clone。恢复仅用于观察封存值，不是产品恢复捷径。
3. 真实 MV3/native smoke：同 authorizationId 的 A→B preview 和精确 URL 变化均拒绝；A 幂等返回；两页此前 FileList 均 0。篡改 fill preview 拒绝后，原 A 的合法单次 fill 上传一图并完整读回标题/正文，B 始终零上传；第二次 fill 拒绝。

## 整体授权边界复核

- 入口白名单：host 与 worker 只新增 media.put / draft.import / draft.preview / draft.fill；schema 拒绝额外字段、路径和任意脚本；没有 submit/delete/cookie/任意网络接口。
- 调用者边界是同 OS 用户与 token 持有者：Unix socket 与目录权限、token 校验、native 固定 host。userInstruction 是可审计委托内容，不是插件能验证的自然语言真实性，也不是独立 AI 进程身份认证。
- 四动作不能创建首次个人声明；agent_import 要求既有同 session profile/evidence。panel 的 agent_import 消息实际被拒绝；真实 profile_connect 仍需要可信 sidepanel 来源及当前页面身份观察。
- worker.js:249–265 的 native 与 sidepanel 共享串行 tail；并发第二 preview 不能在首个 prepare 尚未完成时抢占绑定。调用来源由 xhs-contract.js:3 限定本扩展 sidepanel 顶层。
- 单图字节分块有顺序/总量/数量/时效限制；MIME/signature/真实 createImageBitmap/digest/尺寸与任务媒体绑定；未加权限或放宽 CSP。
- 许可在 fill 前消费；attempt 在页面副作用前落盘。异常/中断保持未知锁，host timeout/disconnect 对 import/fill 保守 possibleWrite，不提供自动重试。
- 表单回读仅为 filled_not_published；无 receipt 自动生成、无提交动作。真实 smoke 明确 receipt 为 null。

## 限制与后续门禁

所有浏览器操作使用独立 scratch Chrome for Testing persistent profile；创作中心 HTTPS 请求由本地 fixture fulfill，其余 HTTPS abort，未接触真实平台账号或服务器。scratch manifest 仅将同一个 creator optional host 预授予，正式 JS 不改；因此不证明生产权限弹窗、日常已加载版本、工具栏侧栏或真实选择器兼容。单元/独立内存探针使用 mock decode，真实 decode 证据来自已实跑的 MV3 smoke，不能混淆。

工作树原有开发修改保持原样。本报告不替代质量审查。父代理可继续派独立质量审查；通过后再按既有真实验收授权门禁推进，禁止为方便真实验收迁移/清除未知状态或由 Agent 代作首次个人声明。
