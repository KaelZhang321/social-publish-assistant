import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

test('real editor continuity: exact stage text and both node references', {timeout:120000}, () => {
  assert.ok(process.env.CHROME_BIN, 'CHROME_BIN must name Chrome for Testing');
  const result=spawnSync('python3',['scripts/editor_continuity_smoke.py'],{cwd:new URL('..',import.meta.url),encoding:'utf8',timeout:110000});
  assert.equal(result.status,0,`${result.stdout}\n${result.stderr}`);
  const report=JSON.parse(result.stdout.trim().split('\n').at(-1));
  assert.equal(report.result,'PASS');
  assert.equal(report.scenarios,18);
});
