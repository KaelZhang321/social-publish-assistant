import {readdirSync,readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
for(const folder of ['extension','scripts','tests'])for(const file of readdirSync(folder).filter(f=>f.endsWith('.js'))){const p=spawnSync(process.execPath,['--check',`${folder}/${file}`],{encoding:'utf8'});if(p.status!==0){console.error(p.stderr);process.exit(1);}console.log(`syntax OK ${folder}/${file}`);}
JSON.parse(readFileSync('extension/manifest.json','utf8'));
console.log('manifest JSON OK');
