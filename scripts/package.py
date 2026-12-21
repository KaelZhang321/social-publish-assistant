"""Allowlist-only release; never include local manuscripts, profiles, caches or backups."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
dist = root / 'dist'
dist.mkdir(exist_ok=True)

# 1) Extension package: load unpacked or upload to Chrome Web Store (manifest at zip root).
extension_files = [
    'manifest.json', 'core.js', 'worker.js', 'native-bridge.js',
    'sidepanel.html', 'sidepanel.js', 'style.css', 'xhs-contract.js', 'xhs-dom.js',
    'icons/icon16.png', 'icons/icon32.png', 'icons/icon48.png', 'icons/icon128.png',
]
extension_zip = dist / 'social-publish-assistant-0.5.0.zip'
with ZipFile(extension_zip, 'w', ZIP_DEFLATED) as z:
    for name in extension_files:
        z.write(root / 'extension' / name, name)
with ZipFile(extension_zip) as z:
    assert sorted(z.namelist()) == sorted(extension_files)
    assert z.testzip() is None

# 2) Local AI bridge bundle: for installing the native host + CLI beside an already loaded extension.
bridge_files = [
    'extension/core.js', 'extension/xhs-contract.js',
    'native-host/host.mjs', 'tools/spa-task.mjs', 'tools/spa-mcp.mjs', 'scripts/install_native_host.py',
    'skills/social-publish-assistant/SKILL.md', 'docs/protocol/agent-protocol-v1.md',
]
bridge_note = (
    '社媒发布助手 v0.5.0 本地桥组件安装说明\n'
    '1. 解压到任意目录（内含 extension/core.js、native-host/host.mjs、tools/spa-task.mjs、scripts/install_native_host.py）。\n'
    '2. 在 chrome://extensions 查看已加载扩展的 ID（32 位 a-p），然后运行：\n'
    '   python3 scripts/install_native_host.py --extension-id <你的扩展ID>\n'
    '   若从仓库根目录安装，可直接运行 python3 scripts/install_native_host.py（按 extension/ 绝对路径推导 ID）。\n'
    '3. 在 chrome://extensions 重新加载 0.5.0 扩展，打开侧栏设置页查看“本地桥已连接”。\n'
    '4. 运行 node tools/spa-task.mjs ping 验证；MCP 客户端可启动 node tools/spa-mcp.mjs。\n'
    '本桥只接受任务包提案与脱敏摘要读取，不开放网络端口，不自动导入/确认/发布。\n'
)
bridge_zip = dist / 'social-publish-assistant-0.5.0-bridge.zip'
with ZipFile(bridge_zip, 'w', ZIP_DEFLATED) as z:
    for name in bridge_files:
        z.write(root / name, name)
    z.writestr('BRIDGE-INSTALL.txt', bridge_note)
with ZipFile(bridge_zip) as z:
    assert sorted(z.namelist()) == sorted(bridge_files + ['BRIDGE-INSTALL.txt'])
    assert z.testzip() is None

print(f'Packaged and verified {extension_zip} ({len(extension_files)} allowlisted extension files)')
print(f'Packaged and verified {bridge_zip} ({len(bridge_files)} bridge files + install note)')
