import {readdirSync, readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';

for (const folder of ['extension', 'scripts', 'tests', 'tools', 'native-host']) {
  for (const file of readdirSync(folder).filter((f) => /\.(js|mjs)$/.test(f))) {
    const p = spawnSync(process.execPath, ['--check', `${folder}/${file}`], {encoding: 'utf8'});
    if (p.status !== 0) { console.error(p.stderr); process.exit(1); }
    console.log(`syntax OK ${folder}/${file}`);
  }
}
const manifest = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
assert.deepEqual([...manifest.permissions].sort(), ['clipboardWrite', 'nativeMessaging', 'scripting', 'sidePanel', 'storage']);
assert.deepEqual(manifest.optional_host_permissions, ['https://creator.xiaohongshu.com/*']);
for (const key of ['host_permissions', 'content_scripts', 'externally_connectable', 'web_accessible_resources']) assert.equal(manifest[key], undefined);
assert.equal(manifest.version, JSON.parse(readFileSync('package.json', 'utf8')).version);
assert.equal(manifest.version, '0.6.0');
assert.equal(manifest.content_security_policy.extension_pages, "script-src 'self'; object-src 'none'; connect-src 'none'");
const hostModule = readFileSync('native-host/host.mjs', 'utf8');
assert.match(hostModule, /com\.kael\.social_publish_assistant/);
assert.match(hostModule, /task\.package\.propose/);
assert.doesNotMatch(hostModule, /console\.log\(/);
console.log('manifest JSON, exact permission allowlist, CSP, version and native host checks OK');
