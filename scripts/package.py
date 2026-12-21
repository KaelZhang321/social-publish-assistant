"""Allowlist-only release; never include local manuscripts or caches."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
root = Path(__file__).resolve().parents[1]
files = ['manifest.json', 'core.js', 'worker.js', 'sidepanel.html', 'sidepanel.js', 'style.css', 'xhs-contract.js', 'xhs-dom.js']
out = root / 'dist' / 'social-publish-assistant-0.3.0.zip'
out.parent.mkdir(exist_ok=True)
with ZipFile(out, 'w', ZIP_DEFLATED) as z:
    for name in files:
        z.write(root / 'extension' / name, name)
with ZipFile(out) as z:
    assert sorted(z.namelist()) == sorted(files)
    assert z.testzip() is None
print(f'Packaged and verified {out} ({len(files)} allowlisted extension files)')
