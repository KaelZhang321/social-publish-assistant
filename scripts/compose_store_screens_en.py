"""Compose English 1280x800 documentation screenshots from real v0.5 UI captures (/tmp/store_raw_en)."""
import sys
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from compose_store_screens import background, paste_panel, draw_text_block  # noqa: E402

RAW = Path('/tmp/store_raw_en')
OUT = ROOT / 'store' / 'screenshots' / 'en'
OUT.mkdir(parents=True, exist_ok=True)

SLIDES = [
    ('01-pending-workbench.png', 'pending.png',
     'SOCIAL PUBLISH ASSISTANT · 0.5.0',
     ['Turn publishing', 'into a controlled', 'manual handoff'],
     ['A local-first publishing desk: task queue, manual handoff,', 'receipts and evidence — inside one Chrome side panel.'],
     [('01', 'Four-state task queue; never auto-posts'),
      ('02', 'Task packages: JSON + one local image'),
      ('03', 'Read-only adapter health, no bypassing warnings'),
      ('04', 'Orca / OpenCode / MCP: read-only + proposal tools')],
     'CHROME SIDE PANEL · LOCAL-FIRST · ZERO NETWORK'),
    ('02-history-records.png', 'history.png',
     'RECORDS · EVIDENCE · AUDIT',
     ['Every publish', 'leaves a trail'],
     ['Manual receipts, full-text checks and platform status are separate.', 'Archiving keeps receipts; summary exports omit body text.'],
     [('01', 'Filter by platform / status / keyword / date'),
      ('02', 'Live receipt pre-check; no write, no state change'),
      ('03', 'One-click conflict resolution: draft / published / archive'),
      ('04', 'Conflict audit package keeps both sides of the record')],
     'EVIDENCE FIRST · REDACTED BY DEFAULT'),
    ('03-health-bridge.png', 'settings_top.png',
     'ADAPTER HEALTH · LOCAL BRIDGE · 0.5.0',
     ['See adapter changes.', 'Never force through.'],
     ['Read-only inspection of Xiaohongshu Creator Center:', 'page type, login/risk prompts, selector hits, adapter version.'],
     [('01', 'Adapter xhs-dom-2 · zero-write health check'),
      ('02', 'Ordered account aliases; referenced profiles protected'),
      ('03', 'Restore preflight summary; writes only after confirmation'),
      ('04', 'Local bridge & MCP: read-only/proposal, no network port')],
     'READ-ONLY HEALTH CHECK · STRICT ERROR CODES'),
]


def main():
    bg = background()
    for out_name, raw_name, eyebrow, titles, subs, bullets, footer in SLIDES:
        canvas = bg.copy()
        paste_panel(canvas, Image.open(RAW / raw_name))
        draw_text_block(canvas, eyebrow, titles, subs, bullets, footer)
        path = OUT / out_name
        canvas.convert('RGB').save(path, optimize=True)
        print('wrote', path, canvas.size)


if __name__ == '__main__':
    main()