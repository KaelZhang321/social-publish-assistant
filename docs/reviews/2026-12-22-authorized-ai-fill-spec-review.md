# 2026-12-22 受限 AI 小红书填入：独立规格审查

## 结论：SPEC_BLOCKED

**不得进入质量 PASS、日常 Chrome 重载或真实首篇填表。** 发现两个可复现阻断：个人账号锁被本地 UUID 冒充稳定身份而绕过；同一授权可在首次预览后改绑另一个 tab 并实际填入。现有 79 项单测和原始 native/MV3 smoke 均通过，不能覆盖这两条失败路径。

审查仅针对当前工作树实现与本次授权边界；未修改实现、未重载日常 Chrome、未真实填表、未发布、未 commit/push。独立质量审查仍待规格修复复审通过。

## 已独立执行的验证

- `npm test`：79 tests / 79 pass / 0 fail。
- `npm run check`：JS syntax、manifest 精确权限、CSP、版本及 native host 检查通过。
- `python3 scripts/agent_fill_smoke.py`：PASS，真实 scratch MV3 worker → native host → token-authenticated Unix socket → 固定适配器上传与全文表单回读；没有平台请求或提交。
- 独立状态机复现：`node /Users/kael/.hermes/cache/scratch/spa-spec-repro.mjs`，实际接受第二个人别名任务并创建第二次 attempt，第一任务仍 submission_unknown。
- 独立 MV3/native 复现：`python3 /Users/kael/.hermes/cache/scratch/spa-spec-repreview-smoke.py`，同一 authorizationId 的第二次 preview 改绑新 tab，随后成功填入第二 tab，原 tab 零上传。

两个独立探针均只在 Hermes scratch 创建；没有改动正式测试或实现。第二探针由已读取的 `scripts/agent_fill_smoke.py` 派生，保持正式 JS 字节不变，只改变测试步骤。其末尾继承的 `result:PASS` 仅表示原 smoke assertions 通过，不是本审查通过；阻断证据为额外的 BUG 输出与现场断言。

## 阻断 S1 / P1：个人账号导入把本地 UUID 当成稳定平台身份，未知锁跨别名失效

### 代码证据

- `extension/core.js:325–327`：`importPackage` 将无 stableId 个人配置的 `platformAccountId` 赋为 `p.id`：`p.stableId ?? p.id`。新增 agent_import 正是通过该路径导入（`:813–823`）。
- `extension/core.js:101–113`：`identities` 在 `xhs.identity.stableId === null` 时继续用 `x.platformAccountId`；由于上面的 UUID 非空，`locked` 不再走 `!a.stable || !b.stable` 的保守全平台锁，而把两个本地 UUID 当成两个不同平台账号。
- `extension/core.js:904–914`：`xhs_begin` 复用同一 `locked`，第二次 attempt 也可被授权，而不只是多导入一个本地草稿。
- `tests/v03-fixes.test.js:28` 的绿色“personal bindings conservatively lock entire platform”使用其 `add` 测试助手创建任务，没有覆盖实际 `importPackage` 的 UUID fallback；`tests/agent-fill.test.js` 也未覆盖两个个人别名 + 重建 controller/store + 已持久化未知任务。

### 可复现步骤

在完全内存的 `createStore` 中，全部为合成数据：

1. 用 `profile_save` 建两个 `stableId:null`、同 session 的已声明配置，别名甲/乙（可为同一个页面昵称）。这是既有合法配置，并非 AI 调用声明接口。
2. 通过真实 `createAgentFill` 的 media.put → draft.import 给甲导入单图稿，得到 t1。
3. 用现有 reducer 的 confirm → xhs_bind → xhs_begin → `xhs_result(success:false)` 产生持久化 t1 submission_unknown。没有页面副作用；这里只模拟一次已未知的既有执行。
4. 用同一 backing storage 重建 createStore 和 createAgentFill，模拟 worker 重启后内存 permit 丢失；不得解除 t1 锁。
5. 对乙走 media.put → draft.import。**实际成功，而应因个人模式全平台未知锁拒绝。**
6. 对 t2 走 confirm → xhs_bind → xhs_begin。**实际也成功。**

实际输出（随机 UUID 略去）：

```text
BUG: second personal-alias import accepted despite persistent unknown <t2-id>
[
  {title: 合成第一篇, status: submission_unknown, stableId: null,
   platformAccountId: <甲-local-UUID>, attempt: unknown},
  {title: 合成第二篇, status: handed_off, stableId: null,
   platformAccountId: <乙-local-UUID>, attempt: unknown}
]
```

重启并非该错误的原因，只让新增 agent controller 的一次性内存许可不再掩盖既有持久化锁缺陷；普通 import_package/panel 路径也受同一核心问题影响。

### 规格影响及修复验收建议

违反无真实 stableId 时的保守个人账号锁和“partial/unknown 保持锁不可重试”。两个个人配置可以对应同一个真实账号，也不能凭昵称区分；不得把本地 UUID 当平台稳定身份。应在身份键推导处显式区分 personal 与 verified stable evidence，同时处理已经按此路径保存的任务，不能仅修改未来导入。

补失败测试：实际 agent/import_package 路径创建两个不同 local UUID 的个人配置任务，覆盖 handed_off、submission_unknown、worker/store 重建、backup restore 与历史 UUID fallback；第二次导入/写入必须拒绝，原 attempt/未知状态不得变化。建议增加 scratch MV3/native 集成场景证明该路径在 worker 重建后仍阻断。

## 阻断 S2 / P1：preview 不是不可变目标，同一授权能在预览后换 tab

### 代码证据

- `extension/agent-fill.js:64`：permit.snapshot 只在导入时创建，tabId 固定为 0 / 默认 URL。
- `extension/agent-fill.js:20–24`：current 比较的是该导入 snapshot，而非已经返回给调用者的 preview 目标。
- `extension/agent-fill.js:67–72`：每次 draft.preview 都可传新的 tabId/url，并无“已有 preview 则目标必须完全一致”检查；直接覆盖 `permit.preview`。
- `extension/agent-fill.js:74–79`：fill 只需匹配最后覆盖的 preview，authorizationId 不变。

### 真实 scratch MV3/native 复现

在原 `scripts/agent_fill_smoke.py` 的正常 import 与首次 preview 之后（都使用正式 worker/controller/DOM adapter）：

1. 保留空白 fixture tab A 的首次 preview；不执行 fill。
2. 新开同一合成账号的空白 fixture tab B，保持完全相同 URL。
3. 使用**相同 authorizationId** 调用 `xhs.draft.preview({tabId:B,url})`。
4. 返回新的 preview 后，用同一 authorizationId 调用 draft.fill。
5. **实际 B 收到一张图片及完整标题/正文，A 的 FileList 长度仍为 0。** 正常第二次 fill 拒绝检查依然通过，故原 smoke 不能发现目标重绑定。

实际输出：

```text
BUG: same authorization accepted second preview on different tab 1135259387 1135259388
BUG: fill succeeded on second tab under unchanged authorizationId
```

同一覆盖分支也允许在另一个仍合法的新建 URL 上重新 preview；本次实际运行证明的是相同 URL 的换 tab，不将未运行的 URL 变体宣称为运行证据。

### 规格影响及修复验收建议

违反“完整媒体摘要/账号/task revision/tabURL/完整 preview 与授权绑定，预览后换 tab 拒绝”。重新获取 preview 不能隐式成为同一授权的目标变更许可；当前不是仅拒绝篡改 fill 请求，而是上游 preview 重新定义授权。

首次成功 preview 后冻结其精确目标与完整快照；后续 preview 可允许对同一不可变目标做只读复核，但不同 tab/URL 必须拒绝且不得覆盖原 preview。如果产品希望重新选目标，应另立明确重新授权契约，不能静默复用本次许可。

补失败测试：A preview → B preview 应拒绝；A preview → 同 tab 不同精确 URL 应拒绝；原 preview 保持不变；两页均零上传；随后按明确的恢复策略处理原授权。新增实际 native/MV3 fixture 检查，不能只修改传给 fill 的 preview.tabId（现有测试仅覆盖后者）。

## 其他规格核验结果（非整体验收 PASS）

| 要求 | 当前实际证据与边界 |
|---|---|
| 受限四动作及串行 | host.mjs:15、worker.js:185/215/249–252；native 与 panel 共享 tail，无新增通用执行动作 |
| 调用者身份 | user-only Unix socket、700/600 权限、token；Chrome native host 固定名称；不是 HTTP loopback 服务。信任边界为同 OS 用户/token 持有者，不是独立 AI 进程身份或自然语言授权真实性证明 |
| 首次个人声明不可由四动作创建 | agent_import 只解析既有 profile 并检查同 session/evidence；profile_connect 仍在 trusted sidepanel 路径。合成 fixture 声明不是真人声明证据 |
| MIME、实际 decode、尺寸/字节上限 | agent-fill.js:31–48 的白名单、5MiB、签名、createImageBitmap、尺寸/像素检查；独立 smoke 使用真实 decode。没有把伪图片的单测 mock 当真实 decode 证据 |
| 完整媒体/全文/profile/revision 比较 | previewSnapshot 含 media/profile/标题正文；current 与 guided_fill 复核；但目标冻结失败见 S2 |
| attempt 先落盘、部分未知保留 | worker.js:156–170，core.js:904–933；已有未知不可直接重试同任务；但跨个人别名锁失败见 S1 |
| 空白/旧稿/更新页保护 | 固定 inspect 与 DOM noExisting、未知参数拒绝、仅新建路径；本次未重新跑全部旧版 DOM 异常 smoke，不以静态审阅替代它们 |
| 不新增 JS/path/cookies/submit/delete | 新动作 schema 固定；媒体只接字节；固定 ISOLATED 顶层 xhsDOM；权限/CSP check 通过，无新增上述能力 |
| 表单证据不冒充发布 | 返回 form observation/filled_not_published，无提交动作；receipt 与发布结果仍分层 |

## 测试环境与未验收范围

Chrome for Testing 位于 `$CHROME_BIN`，仅临时 persistent profile。HTTPS 全部由本地 fixture fulfill 或 abort；未访问真实平台服务器。仅 scratch manifest 将原有同域 optional host 预授予，正式 JS 不变，因此不证明正常权限弹窗、日常已安装扩展、工具栏侧栏或真实平台选择器兼容。未运行其余五份历史 browser smoke，也未重打包，避免改动无关产物；开发报告的这些结果仅保留为开发自报，不作为本审查独立证据。

修复后需先补并看见这两个回归失败，再提交独立规格复审；通过之后才可另派质量审查。真实第一篇仍须检查合法账号声明及历史未知锁，不得以测试合成账号、修改本地存储或旧桥兜底绕过。
