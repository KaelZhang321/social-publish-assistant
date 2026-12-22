# 2026-12-22 受限 AI 填表：独立质量审查

## 结论：REQUEST_CHANGES

发现一个 P1 媒体连续性阻断：上传之后、文本阶段异步解码期间，将 FileList 替换为字节不同但 name/size/type/lastModified 完全相同的文件，现有适配器仍继续写入标题正文并返回 form_readback。**暂不批准日常 Chrome 重载或真实首篇填表。** 规格通过与 92 tests 全绿不能替代此质量门禁。

审查只读实现；未 reload 日常浏览器、未触及真实账号/平台流量/真实 storage、未上传真实媒体、未发布、未 commit/push。唯一项目新增文件为本报告，独立探针均在 Hermes scratch。

## Must fix

### Q1 / P1 — FileList 只比较元数据，未识别异步期间同元数据换图

**定义与调用证据：**

- `extension/xhs-dom.js:94–95`：fileFingerprint / sameFile 只包含和比较 name、size、type、lastModified，不包含文件字节或摘要。
- `xhs-dom.js:113–127`：assertMedia 对仍存在的 populated FileList 只调用 sameFile；像素比较读取的是旧预览 img，而不是当前 File 对应的字节。
- `xhs-dom.js:131–136`：text 阶段等待真实 createImageBitmap 及 Image.decode；等待期间用户/页面可以更换 FileList。
- `xhs-dom.js:163–188`：文本写入前及之后虽反复 assertUploaded，但沿用上述元数据判断，最终 snapshot 也只读当前预览。
- `extension/worker.js:161–168`：上传基线落盘后调用该 text 阶段；一旦适配器错误返回成功，worker 会保存 xhs_result success:true / form_readback。

**独立真实浏览器复现：**

运行 `python3 /Users/kael/.hermes/cache/scratch/spa-quality-media-probe.py`。使用 Chrome for Testing、合成 HTML fixture、生产 xhsDOM 原函数（仅去掉 export 以便装入测试页），所有网络请求本地 fulfill 或 abort，不访问真实平台。

1. 用 canvas 生成红、蓝两张有效 2×2 PNG，在 IEND 后填充使文件大小完全相同。两图均使用真实浏览器解码；不是 mock 图片字节。
2. 先通过生产 upload 阶段上传红图并获得 baseline，预览为红图。
3. 包装 createImageBitmap：真实解码完成后、Promise 返回给生产 text 阶段前，将 FileList 换成蓝图，指定与 baseline 完全相同的 name/type/lastModified。保留旧预览，模拟异步换图时预览尚未更新。
4. 实测返回：`fileBytesChanged:true, metadataIdentical:true, text:true, title:"合成竞态", body:"合成完整正文", verification:"form_readback_only_not_submitted"`。
5. 相同探针中 account、精确 URL、risk、已有正文、不同文件名换图五个对照均正确拒绝，正文未写入，故问题不是探针绕过所有防护。

**影响：** 授权绑定的媒体字节已经变化，但会继续文本副作用并报填表回读成功。旧预览在新文件上传期间仍可保留，不能用其像素一致证明当前 FileList 仍是获准文件。本复现不声称发生远端提交，恰恰证明本地媒体授权检查与成功判据存在空隙。

**修复要求：** 对仍携带文件的输入做字节级连续性校验，绑定上传时的授权摘要或等价的不可变文件证据，而非仅文件名/大小/时间。任何新增 arrayBuffer/digest 等 await 之后，必须再次验证账号、精确 URL、风险、文本及 FileList 本身未在校验期间替换；在首个文本副作用前完成同步最终守卫。保留真实平台会清空/移除 file input 的兼容分支，但不得以允许空控件为理由接受存在且换字节的控件。异常停止后续写入并保留未知保护，不自动重新上传或重试。补正式失败回归后独立复审。

## 非阻断建议

- `native-host/host.mjs:86` 对无效 extension response 的 fallback 固定 `possibleWrite:false` 且 next 为“重试或在侧栏操作”；与同文件 `133–138,201–205` 对 import/fill 的保守标注不一致。当前 worker 正常返回对象，不是本轮已证实可触发的正常调用缺陷，故列非阻断；建议按 pending entry.action 保守区分并禁止 stateful 重试提示。
- 新增五个 worker 故障注入场景宜纳入正式 tests，避免现有 controller 测试的 mock handle 掩盖 worker 落盘阶段回归。

## 实际执行及通过部分

| 命令 / 检查 | 本轮真实结果 |
|---|---|
| `npm test` | 92 passed / 0 failed |
| `npm run check` | JS syntax / exact manifest permission allowlist / CSP / version / native host 检查通过 |
| `git diff --check` | 通过 |
| `node --test /Users/kael/.hermes/cache/scratch/spa-quality-worker-probe.mjs` | 独立 5 tests / 5 pass |
| `TMPDIR=/Users/kael/.hermes/cache/scratch python3 scripts/agent_fill_smoke.py` | 真实隔离 MV3 + native socket smoke PASS |
| `python3 /Users/kael/.hermes/cache/scratch/spa-quality-media-probe.py` | 六个对抗场景；五项正常拒绝，一项同元数据换图错误放行（Q1） |

### 并发、持久化、权限：新增 worker 注入证据

独立探针实际导入 worker.js，使用合成 Chrome API / 内存 storage；不是实际平台 API，也不把 mock DOM 结果称为真实浏览器验收。

1. xhs_begin storage.set 拒绝：零 upload/text 调用，permit 已消费，第二次 fill 拒绝；未落盘 attempt 不会产生页面副作用。
2. upload 成功后 writing_text 基线 storage.set 拒绝：仅一次 upload，零 text；失败结果落为 submission_unknown；不能重试。
3. upload 之后 storage 持续故障，连失败结果都无法保存：原已落盘 handed_off + attempt.result unknown 保留；重建 createStore 后仍读到未知 attempt，零 text，不误报成功。
4. preview 后撤销 host 权限：零 upload/text，fill 拒绝；重新有权限也不能复用已消费授权。
5. 同时两条 native fill：共享 tail，恰好一条成功一条拒绝，仅一次 upload / text，持久化 form_readback。

### 其余代码边界

- `worker.js:249–265` native/panel 共用 tail；`core.js:1042–1056` store 串行 get/reduce/set，set 成功之前不返回；`worker.js:156–170` 先落 attempt，再上传、落 baseline、写文本，失败不自动重跑。
- `agent-fill.js:29–49` 分块白名单、顺序/数量/大小限制、PNG/JPEG 签名、真实解码尺寸与 SHA-256 描述；`51–65` 导入比对媒体描述、既有同 session profile、单篇单图和委托审计。`81–87` 在 guided fill 前消费许可。
- `xhs-contract.js:3` 拒绝非本扩展顶层 sidepanel 来源；worker panel allowlist 不含 agent_import；native 与 host 都限制四个新增动作，无 submit/delete/cookie/任意 JS 路径。权限由 dom() 每次检查，不依赖 preview 时已授权。
- `core.js:101–123,334–337,819–837,914–926,1042–1056` 个人身份未知保守锁、agent import / begin 双重锁及迁移备份路径；本轮 92 正式测试与实际 MV3 stop/wake smoke 重跑通过，未清空或重写真实未知记录来取得通过。
- 原始 userInstruction 属授权审计的私有状态，不应作为公开诊断输出；新错误路径主要为固定文案，native audit 不写正文、图片或 token。未发现本轮需单列 must-fix 的凭据泄露。恶意字段名等历史原样错误并非本报告已验证的新增泄露。

## 限制与下一门禁

真实 MV3 smoke 只在 scratch persistent profile 运行；同一个 optional creator host 在 scratch manifest 预授予，生产 JS 字节不改，不证明生产权限弹窗/工具栏侧栏/真实 DOM 兼容。独立媒体竞态探针直接测试真实浏览器中的固定 DOM 函数，worker 故障探针使用 mock Chrome API，两者证据等级分开。未运行真实账号填表，也未重新 package。

请先修 Q1、加入失败回归，重新执行质量复审。通过后才可由父任务按已有具体授权与真实未知锁对账情况推进首篇只填不发布；不能将本报告中 smoke PASS 解读为真实填表批准。
