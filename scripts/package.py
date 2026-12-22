"""Allowlist-only release; never include local manuscripts, profiles, caches or backups."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
dist = root / 'dist'
dist.mkdir(exist_ok=True)

# 1) Extension package: load unpacked or upload to Chrome Web Store (manifest at zip root).
extension_files = [
    'manifest.json', 'core.js', 'worker.js', 'native-bridge.js', 'agent-fill.js', 'history-retirement.js',
    'sidepanel.html', 'sidepanel.js', 'style.css', 'xhs-contract.js', 'xhs-dom.js',
    'icons/icon16.png', 'icons/icon32.png', 'icons/icon48.png', 'icons/icon128.png',
]
extension_zip = dist / 'social-publish-assistant-0.6.0.zip'
with ZipFile(extension_zip, 'w', ZIP_DEFLATED) as z:
    for name in extension_files:
        z.write(root / 'extension' / name, name)
with ZipFile(extension_zip) as z:
    assert sorted(z.namelist()) == sorted(extension_files)
    assert z.testzip() is None

# 2) Local AI bridge bundle: for installing the native host + CLI beside an already loaded extension.
bridge_files = [
    'extension/core.js', 'extension/history-retirement.js', 'extension/xhs-contract.js',
    'native-host/host.mjs', 'tools/spa-task.mjs', 'tools/spa-mcp.mjs', 'scripts/install_native_host.py',
    'skills/social-publish-assistant/SKILL.md', 'docs/protocol/agent-protocol-v1.md',
]
bridge_note = (
    '社媒发布助手 v0.6.0 本地桥组件安装说明\n'
    '1. 解压到任意目录（内含 extension/core.js、native-host/host.mjs、tools/spa-task.mjs、scripts/install_native_host.py）。\n'
    '2. 在 chrome://extensions 查看已加载扩展的 ID（32 位 a-p），然后运行：\n'
    '   python3 scripts/install_native_host.py --extension-id <你的扩展ID>\n'
    '   若从仓库根目录安装，可直接运行 python3 scripts/install_native_host.py（按 extension/ 绝对路径推导 ID）。\n'
    '3. 在 chrome://extensions 重新加载 0.6.0 扩展，打开侧栏设置页查看“本地桥已连接”。\n'
    '4. 运行 node tools/spa-task.mjs ping 验证；MCP 客户端可启动 node tools/spa-mcp.mjs。\n'
    '本桥接受提案/脱敏摘要，以及明确委托的单篇小红书媒体绑定导入、预览与一次填入；历史清理仅限四项具名本地测试会话且先写私有完整备份。不开放网络端口、不提交、不删除远端内容。详见协议与Skill。\n'
)
bridge_zip = dist / 'social-publish-assistant-0.6.0-bridge.zip'
with ZipFile(bridge_zip, 'w', ZIP_DEFLATED) as z:
    for name in bridge_files:
        z.write(root / name, name)
    z.writestr('BRIDGE-INSTALL.txt', bridge_note)
with ZipFile(bridge_zip) as z:
    assert sorted(z.namelist()) == sorted(bridge_files + ['BRIDGE-INSTALL.txt'])
    assert z.testzip() is None

print(f'Packaged and verified {extension_zip} ({len(extension_files)} allowlisted extension files)')
print(f'Packaged and verified {bridge_zip} ({len(bridge_files)} bridge files + install note)')
