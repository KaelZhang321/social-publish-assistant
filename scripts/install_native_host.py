#!/usr/bin/env python3
"""Install the local native messaging host manifest for the current user.

Chrome only. Writes a per-user manifest into Chrome NativeMessagingHosts folders.
No admin rights, no network, no browser profile edits.
"""
import argparse
import glob
import hashlib
import json
import os
import platform
import shlex
import shutil
import stat
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HOST_NAME = "com.kael.social_publish_assistant"


def extension_id_for_path(path: Path) -> str:
    digest = hashlib.sha256(str(path.resolve()).encode("utf-8")).hexdigest()[:32]
    return "".join(chr(ord("a") + int(c, 16)) for c in digest)


def runtime_dir() -> Path:
    home = Path.home()
    if sys.platform == "darwin":
        return home / "Library" / "Application Support" / "social-publish-assistant" / "bridge"
    if sys.platform == "win32":
        return Path(os.environ.get("LOCALAPPDATA", home / "AppData" / "Local")) / "social-publish-assistant" / "bridge"
    return Path(os.environ.get("XDG_RUNTIME_DIR", home / ".local" / "state")) / "social-publish-assistant" / "bridge"


def host_manifest_dirs():
    home = Path.home()
    if sys.platform == "darwin":
        return [
            home / "Library" / "Application Support" / "Google" / "Chrome" / "NativeMessagingHosts",
            home / "Library" / "Application Support" / "Google" / "Chrome for Testing" / "NativeMessagingHosts",
            home / "Library" / "Application Support" / "Chromium" / "NativeMessagingHosts",
        ]
    if sys.platform.startswith("linux"):
        return [
            home / ".config" / "google-chrome" / "NativeMessagingHosts",
            home / ".config" / "chromium" / "NativeMessagingHosts",
        ]
    return []


def find_node(explicit=None):
    candidates = []
    if explicit:
        candidates.append(explicit)
    candidates += ["/opt/homebrew/bin/node", "/usr/local/bin/node"]
    candidates += sorted(glob.glob(str(Path.home() / ".nvm" / "versions" / "node" / "*" / "bin" / "node")), reverse=True)
    found = shutil.which("node")
    if found:
        candidates.append(found)
    for candidate in candidates:
        if candidate and os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--extension-id", action="append", default=[], help="allowed chrome-extension ID (repeatable)")
    parser.add_argument("--extension-dir", default=str(ROOT / "extension"), help="unpacked extension directory used to derive the ID")
    parser.add_argument("--node", default=None, help="absolute path to Node.js 18+ executable")
    parser.add_argument("--uninstall", action="store_true")
    args = parser.parse_args()

    directories = host_manifest_dirs()
    if not directories:
        print(json.dumps({"ok": False, "error": "当前系统未实现自动安装；请手动注册 Native Messaging Host"}, ensure_ascii=False))
        return 1
    if args.uninstall:
        removed = []
        for directory in directories:
            target = directory / f"{HOST_NAME}.json"
            if target.exists():
                target.unlink()
                removed.append(str(target))
        launcher = runtime_dir() / "run-host.sh"
        if launcher.exists():
            launcher.unlink()
        for name in ("bridge.sock", "bridge.token"):
            item = runtime_dir() / name
            if item.exists():
                item.unlink()
        print(json.dumps({"ok": True, "uninstalled": removed}, ensure_ascii=False, indent=2))
        return 0

    node = find_node(args.node)
    if not node:
        print(json.dumps({"ok": False, "error": "找不到 Node.js 18+，请用 --node 指定绝对路径"}, ensure_ascii=False))
        return 1
    derived_id = extension_id_for_path(Path(args.extension_dir))
    extension_ids = sorted(set(args.extension_id or [derived_id]))
    for ext_id in extension_ids:
        if len(ext_id) != 32 or any(c not in "abcdefghijklmnop" for c in ext_id):
            print(json.dumps({"ok": False, "error": f"扩展 ID 无效：{ext_id}"}, ensure_ascii=False))
            return 1

    runtime = runtime_dir()
    runtime.mkdir(parents=True, exist_ok=True)
    os.chmod(runtime, 0o700)
    launcher = runtime / "run-host.sh"
    node_path = Path(node).resolve()
    host_script = (ROOT / "native-host" / "host.mjs").resolve()
    launcher.write_text(f"#!/bin/sh\nexec {shlex.quote(str(node_path))} {shlex.quote(str(host_script))}\n", encoding="utf-8")
    os.chmod(launcher, stat.S_IRWXU)

    manifest = {
        "name": HOST_NAME,
        "description": "Social Publish Assistant local restricted bridge (task packages and redacted summaries)",
        "path": str(launcher),
        "type": "stdio",
        "allowed_origins": [f"chrome-extension://{ext_id}/" for ext_id in extension_ids],
    }
    written = []
    for directory in directories:
        directory.mkdir(parents=True, exist_ok=True)
        target = directory / f"{HOST_NAME}.json"
        target.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        os.chmod(target, 0o644)
        written.append(str(target))
    print(json.dumps({
        "ok": True,
        "host": HOST_NAME,
        "node": str(node_path),
        "extensionIds": extension_ids,
        "launcher": str(launcher),
        "manifests": written,
        "runtimeDir": str(runtime),
        "next": ["在 chrome://extensions 重载 0.5.0 扩展（会显示 nativeMessaging 权限）", "打开一次侧栏，设置页查看本地桥状态", "运行 node tools/spa-task.mjs ping 验证"],
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())