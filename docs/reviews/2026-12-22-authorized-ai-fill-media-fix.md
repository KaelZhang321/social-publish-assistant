# 2026-12-22 受限 AI 填表：媒体连续性 P1 修复

## 状态

**Q1 已修复并完成本地回归，待父任务重新独立质量复审；不批准真实填表。** 未重载日常 Chrome，未访问真实平台，未清除真实 unknown，未真实上传/填入/发布，未 commit/push。网站 docs、商店 assets 与其他并发修改均未编辑。

## 先失败、后通过

- 原独立 `python3 /Users/kael/.hermes/cache/scratch/spa-quality-media-probe.py` 修复前原样执行：六场景中同元数据不同有效 PNG bytes、保留红图旧预览的场景错误返回 `text:true`，标题正文均已写入，verification 为 form_readback_only_not_submitted；其余五场景正确拒绝。
- 新建 `scripts/media_continuity_smoke.py` 后、应用字节校验前执行，真实 Chrome/原生 File/PNG 解码回归实际 AssertionError。初始不同 bytes、decode 换图、标题后/正文后/最终换图等场景错误放行，确认不是只写期待结果的 mock。
- 修复后原独立六场景全部正确拒绝；same-file-metadata 场景 `metadataIdentical:true,fileBytesChanged:true,text:false,title:"",body:""`。
- 新正式回归扩展到 **21 场景**，由 `tests/media-continuity.test.js` 纳入 npm test。CHROME_BIN 与 Python Playwright 为显式测试依赖，不静默跳过真实浏览器回归。

## 实现

生产变更仅在 `extension/xhs-dom.js`，worker 原有持久化/unknown 处理不改。

1. 读取 worker.js 与 agent-fill.js 后沿用现有 **SHA-256** 授权摘要，而非猜测 MD5 或沿用仅预览像素 hash。新 upload baseline 携带 digest；text 校验该 digest 与本次授权 bytes 一致。旧 v1 baseline 可兼容：当前 populated File 仍须实读 bytes 并匹配本次授权 SHA-256。
2. text 首个 await 前同步固定所有当前 File 对象、其控件、disabled/accept 与选择状态。真实 File 不可变：读取固定 File.arrayBuffer，再 SHA-256 对照授权 bytes；每个读取/摘要 await 返回立即同步检查原引用和页面仍成立，不能把异步读取的旧 File 结果拿去批准新 File。
3. createImageBitmap、Image.decode、摘要、arrayBuffer 及最终等待之后，同步复验账号、精确 URL、风险、允许的文本状态、File/控件引用和媒体。每字段写前、focus 后、编辑命令前/回退前、标题 input/change 后及最终 snapshot 前继续同步检查。
4. text 内任意 file input/change 事件即保守停止；监听器 finally 移除。只监听 DOM，不 hook 应用函数、网络或隐藏状态。生产代码没有使用测试中的 API 包装。
5. upload 持有自身构造并设置到 FileList 的 File 引用；仍 populated 时不能被等元数据其他 File 替代。增加上传前重复标题/正文字段守卫，保留懒挂载字段允许为零。
6. 控件在 upload 生命周期已清空/移除、进入 text 时已空：保留原预览校验兼容。text 一旦固定开始，清空、移除、禁用、换控件/换 File 都保守停止。不能借空控件兼容放行仍 populated 的异 bytes 文件。

### 同 bytes 重建 File 策略

- **text 调用开始前**已重建、元数据相同且 bytes 相同：允许通过本次真实摘要重新绑定。
- **text 调用期间**换引用：即使 bytes 相同也拒绝；不重新取当前 File 再重试摘要。
- 标题后换图停止正文；正文后或最终等待换图不返回成功。已有写入不回滚、不覆盖用户现场，worker 保留原 attempt 并落 unknown，不重新上传。

## 正式覆盖与执行结果

| 验证 | 真实结果 |
|---|---|
| `npm test` | **93 passed / 0 failed**；包含新的真实浏览器 21 场景子回归 |
| `npm run check` | 全部语法、权限 allowlist、CSP、版本/native host 检查通过 |
| `npm run package` | extension 14 allowlist 文件、bridge 8 文件 + 安装说明，两个 ZIP 完整性通过 |
| ZIP 内容核验 | dist extension ZIP 中 xhs-dom.js 与当前源码逐字节相同 |
| `git diff --check` | 通过 |
| 原独立 media probe | 六场景全部正确拒绝，原 P1 零标题/正文写入 |
| 原独立 worker probe | **5 tests / 5 pass**：begin/storage/权限/并发/重建未知保护 |
| `scripts/xhs_quality_probe.py` | 全部 **18 场景通过** |
| `scripts/xhs_media_probe.py` | 全部 **8 场景通过**，含新增 same_metadata_old_preview |
| `scripts/agent_fill_smoke.py` | 隔离真实 MV3 + native socket PASS；stop/wake unknown 保留、单次许可/冻结 preview、全文单图回读 |
| `scripts/native_bridge_smoke.py` | PASS，生产 unpacked 扩展 + 已安装 host/CLI，scratch socket，零 HTTPS |
| `scripts/browser_smoke.py` | PASS |
| `scripts/xhs_browser_smoke.py` | PASS，最终代码后重跑仍 PASS |
| `scripts/v04_browser_smoke.py` | PASS |
| `scripts/v05_browser_smoke.py` | PASS |

21 场景涵盖正常、调用前不同/相同 bytes 重建、createImageBitmap 等待中不同/相同 bytes 重建、Image.decode、File.arrayBuffer、授权 digest 与当前 File digest 等待换图、digest 等待切账号/URL/风险/旧稿、标题后/正文 focus/正文后/最终等待换图、change 事件、开始前清空/移除兼容。

真实 MV3 新用例检查 unknown 后原 attempt 的 id/revision/imageDigest/startedAt/mediaBaseline 保留，侧栏重新加载后再次 fill 拒绝。直接 DOM 回归只证明 DOM 边界；worker 探针与真实 MV3 分别证明持久化未知与重试锁，证据层级不混称。

## 测试过程中发现并处理

- 第一次扩展 MV3 gate 测试时，在已暂停串行 worker 的阶段再发 list，排在同一 tail 后导致 180s 超时；改为只读该 **scratch** profile 的 chrome.storage.local，release 后再发正常消息。不是生产适配器挂起。
- 扩大回归运行时发现原 xhs_media_probe 把 upload 阶段清空 input 仍预期为失败，和现有代码/本任务要求的真实生命周期兼容冲突。明确改为成功预期；仅此兼容分支调整，不放宽 populated 换图。原 xhs_quality_probe 的重复标题上传/禁用控件两项实际失败，增加生产同步守卫后全部重跑通过。

## 本轮文件

- 修改 `extension/xhs-dom.js`
- 修改 `scripts/xhs_media_probe.py`
- 新增 `scripts/media_continuity_smoke.py`
- 新增 `tests/media-continuity.test.js`
- 新增本报告
- 重新生成既有 dist 两个 0.5.0 ZIP（忽略产物）；未发布。

附：在默认 profile 的 xiaohongshu-automation skill 记录了 File identity/bytes 双守卫与测试 gate 死锁教训；未修改其他 profile。

## 验收边界

所有浏览器测试为 scratch profile + 合成 fixture，平台请求本地 fulfill/abort。MV3 测试只在 scratch manifest 预授予生产相同 creator optional host，生产 JS 原样；不证明真实权限弹窗、真实平台 DOM 或日常浏览器安装版。**下一步只能独立质量复审，不得用本修复者自验代替批准，不进行真实填表。**
