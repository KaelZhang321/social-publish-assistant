import {readdirSync,readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
for(const folder of ['extension','scripts','tests'])for(const file of readdirSync(folder).filter(f=>f.endsWith('.js'))){const p=spawnSync(process.execPath,['--check',`${folder}/${file}`],{encoding:'utf8'});if(p.status!==0){console.error(p.stderr);process.exit(1);}console.log(`syntax OK ${folder}/${file}`);}
import assert from 'node:assert/strict';
const manifest=JSON.parse(readFileSync('extension/manifest.json','utf8'));
assert.deepEqual([...manifest.permissions].sort(),['clipboardWrite','scripting','sidePanel','storage']);
assert.deepEqual(manifest.optional_host_permissions,['https://creator.xiaohongshu.com/*']);
for(const key of ['host_permissions','content_scripts','externally_connectable','web_accessible_resources'])assert.equal(manifest[key],undefined);
assert.equal(manifest.version,JSON.parse(readFileSync('package.json','utf8')).version);
assert.equal(manifest.version,'0.3.0');
assert.equal(manifest.content_security_policy.extension_pages,"script-src 'self'; object-src 'none'; connect-src 'none'");
console.log('manifest JSON, exact permission allowlist, CSP and version OK');
