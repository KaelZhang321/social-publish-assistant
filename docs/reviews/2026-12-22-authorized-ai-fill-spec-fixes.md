# 2026-12-22 AI 填表规格阻断修复（开发交付，待独立复审）

## 结果与边界

两项 P1 已在实现和回归中修复；**本报告不是独立 SPEC_PASS 或质量批准**。请先重新派独立规格复审，通过后再派质量审查。当前继续禁止日常 Chrome 重载和真实填表。本轮未触碰日常 Chrome、真实平台、真实未知状态或用户回执；未 commit/push。

## 精确变更

- `extension/core.js`：新 import_package / agent_import 的个人配置 `platformAccountId` 保存 `null`，本地 UUID 只用于 `account/accountProfileId`。身份键推导不再把 personal/null identity、personal evidence、local UUID fallback 当作真实平台稳定身份；历史任务、归档及恢复冲突记录共享此推导。`locked` 原有同平台任一未知身份的保守锁不变。
- 修复在读时推导身份，不重写历史任务、attempt、status、log、reconciliation 或备份证据，不新增解除锁通道。已有个人手工核对归档机制也未修改。
- `extension/agent-fill.js`：首次成功 preview 冻结完整 snapshot 与精确 tabId/URL；相同目标且当前 snapshot 不变时只返回防御性 clone，不重新 inspect/绑定。不同 tab/URL 直接拒绝，不覆盖原 preview；revision/media/profile 变化沿用 current 拒绝。首次 prepare 后再次核对当前 snapshot。fill 仍必须使用完整冻结预览，先消费许可，再运行原 guided fill。
- 未增加重新授权动作、重试、强制解锁或自动另建稿路径；需要换目标时须停止，取得用户全新明确授权，不能由 Agent 自创授权绕过。本版本没有原地重新授权接口。
- 新增 `tests/authorized-fill-blockers.test.js`；扩展 `scripts/agent_fill_smoke.py`；同步 `docs/protocol/agent-protocol-v1.md` 与项目 `skills/social-publish-assistant/SKILL.md`。

## TDD 实测

实现修复前，完成有效 fixture 校正后执行：

```sh
node --test tests/authorized-fill-blockers.test.js
```

**13 tests：3 pass / 10 fail**。8 个 personal 锁矩阵场景为 `Missing expected rejection`；新 package 的 platformAccountId 实际为本地 UUID 而非 null；首次 preview 后换 tab 为 `Missing expected rejection`。另外三个既有 revision/media/profile 失效场景本来通过。fixture 调整包括补齐真实测试字节摘要，backup restore 保留本地已声明 profile，避免 session 失效掩盖身份锁复现。

修复后同命令 **13/13 pass**，覆盖：

- 真实 controller media.put → agent_import 创建的个人配置任务；handed_off/submission_unknown × 历史 UUID fallback × backup restore 的 8 场景；每次重建 store/controller 后第二别名 agent_import 拒绝。
- 普通 import_package 可保留本地草稿，但不得 xhs_begin 创建另一 attempt；原未知/交接中完整任务逐字段不变。
- 新 package personal 平台 ID 为 null；冻结后的换 tab/精确 URL 拒绝；同 snapshot 幂等读取仅首次调用 prepare；revision/media/profile 变更不能重新 preview 刷新授权。

## 实际全量执行

从项目根目录执行，下列均已实际成功：

```sh
npm test
npm run check
npm run package
git diff --check
export TMPDIR=/Users/kael/.hermes/cache/scratch
# CHROME_BIN 为已有 Chrome for Testing 可执行文件路径
python3 scripts/browser_smoke.py
python3 scripts/xhs_browser_smoke.py
python3 scripts/v04_browser_smoke.py
python3 scripts/v05_browser_smoke.py
python3 scripts/native_bridge_smoke.py
python3 scripts/agent_fill_smoke.py
```

- `npm test`：**92 tests / 92 pass / 0 fail**，原79基线全部保留，新增13。
- `npm run check`：全部 JS syntax / manifest 精确权限 / CSP / 版本 / native host 检查通过。
- package：14 文件扩展 ZIP、8 文件及说明的 bridge ZIP 已重建并校验。产物为既有 ignored `dist/social-publish-assistant-0.5.0.zip` 与 `dist/social-publish-assistant-0.5.0-bridge.zip`。
- 上列全部六份 browser/native/MV3 smoke 均返回真实 `PASS`。
- 本机 CHROME_BIN：`/Users/kael/.hermes/cache/scratch/social-assistant-browsers/chromium-1223/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`。

### 两项独立探针已转正式回归

原 scratch 探针没有改写，也没有把其旧 `BUG` 输出当成通过依据。对应步骤已纳入正式单测及真实 MV3/native smoke：

1. A 首次 preview → 同 authorizationId 请求 B preview 与同 A 不同精确 URL，均拒绝；原 A preview 幂等返回。两页在此阶段 FileList 都为 0；随后只有原 A 在原授权下执行合成填表，B 始终零上传。
2. 在仅 scratch fixture 中建立第二个人别名；将已持久化的合成任务构造为历史 UUID fallback 的 submission_unknown（不表示真实故障）；通过 CDP `ServiceWorker.stopWorker` 真实停止 MV3 worker，正常 list 消息唤醒新 worker/store/controller；同 token-authenticated native socket 经 media.put → 第二别名 draft.import 被账号锁拒绝。readback 断言整个原任务等于停止前 saved，队列未增加、另一页零上传。

测试开发中发现两处 smoke assertion 本身需要修正：native reply 的 requestId 每次不同，所以幂等比较 preview 而不是整个 transport envelope；错误正文在 `problem.what` 而非 `error.message`。修正断言后重跑 PASS；没有改生产返回结构迎合测试。

## 验证限制与后续门禁

仅独立 scratch Chrome for Testing 148。所有 HTTPS 导航由本地 fixture fulfill，其余 abort；无真实平台服务器请求或发布。scratch manifest 仅预授予原 creator optional host，正式 JS 字节不改。仅 scratch 隔离存储用于合成历史 unknown seed，日常存储完全未触碰；合成账号声明不是真人声明。未验证生产权限弹窗、日常扩展安装/版本、工具栏侧栏或真实选择器。

其他会话已有 README、worker/native/CLI 等开发改动保留；本轮只精确修改上列代码/tests/docs 和重打包 ignored dist，未回滚任何并发 assets/网站文档。下一步必须由父代理安排独立规格复审，SPEC_PASS 后再独立质量审查；不得据此报告真实首篇已填入，也不得为验收清除既有未知锁。
