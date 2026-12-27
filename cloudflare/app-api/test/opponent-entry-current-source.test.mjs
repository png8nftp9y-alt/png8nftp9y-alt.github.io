import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,copyFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';import path from 'node:path';import {spawnSync} from 'node:child_process';import {gunzipSync} from 'node:zlib';
const script=new URL('../scripts/restore-opponent-entry-indexes.sh',import.meta.url).pathname;
const r2Fetch=`import fs from 'node:fs';import {gzipSync} from 'node:zlib';
globalThis.fetch=async(url,init)=>{
 if(init.method!=='GET')throw Error('restore must be read only');
 const key=new URL(url).pathname.split('/').slice(2).map(decodeURIComponent).join('/');
 fs.appendFileSync('requests.txt',key+'\\n');
 if(key.endsWith('/pointers/current.json')&&key.startsWith('tennis-europe/')&&process.env.SOURCE_CASE==='missing')return new Response('',{status:404});
 if(key.includes('/pointers/'))return Response.json({generation:key.split('/').at(-1).replace('.json','')});
 const slot=key.split('/generations/')[1].split('/')[0];
 if(key.endsWith('.json.gz')){
  let data;
  if(key.startsWith('itf/'))data={participants:Array(10000).fill({}),slot};
  else{let count=slot==='current'?1000:slot==='backup-1'?2000:3000;
   if(key.startsWith('tennis-europe/')&&slot==='current'&&process.env.SOURCE_CASE==='incomplete')count=10;
   data={tournaments:{T:{participants:Array(count).fill({})}},slot};}
  return new Response(gzipSync(JSON.stringify(data)));
 }
 return Response.json({tournaments:{T:{}}});
};`;
const jq=`#!/usr/bin/env python3
import sys,json
from pathlib import Path
args=[x for x in sys.argv[1:] if not x.startswith('-')];query=args[0]
doc=json.loads(Path(args[1]).read_text()) if len(args)>1 else json.load(sys.stdin)
if query=='.generation':print(doc['generation'])
elif 'type ==' in query:sys.exit(0 if isinstance(doc.get('tournaments'),dict) else 1)
elif query.startswith('[.tournaments'):print(sum(len(t.get('participants',[])) for t in doc['tournaments'].values()))
else:print(len(doc.get('participants',[])))
`;
for(const mode of ['current','missing','incomplete'])test('Europe opponent entries use newest complete generation, '+mode,()=>{
 const directory=mkdtempSync(path.join(tmpdir(),'cw-entry-current-'));
 try{
  const bin=path.join(directory,'bin');mkdirSync(bin);
  writeFileSync(path.join(bin,'jq'),jq,{mode:0o755});
  mkdirSync(path.join(directory,'scripts'));mkdirSync(path.join(directory,'lib'));
  copyFileSync(new URL('../scripts/restore-private-r2-object.mjs',import.meta.url),path.join(directory,'scripts/restore-private-r2-object.mjs'));
  copyFileSync(new URL('../lib/private-r2-client.mjs',import.meta.url),path.join(directory,'lib/private-r2-client.mjs'));
  const preload=path.join(directory,'mock-r2-fetch.mjs');writeFileSync(preload,r2Fetch);
  const result=spawnSync('bash',[script],{cwd:directory,encoding:'utf8',env:{...process.env,PATH:bin+path.delimiter+process.env.PATH,R2_ACCOUNT_ID:'a'.repeat(32),R2_ACCESS_KEY_ID:'fixture',R2_SECRET_ACCESS_KEY:'fixture',R2_BUCKET:'fixture',SOURCE_CASE:mode,NODE_OPTIONS:'--import='+preload}});
  assert.equal(result.status,0,result.stderr+'\n'+result.stdout);
  const saved=JSON.parse(gunzipSync(readFileSync(path.join(directory,'tmp/opponent-entries/tennis_europe_participant_cache.json.gz'))));
  assert.equal(saved.slot,mode==='current'?'current':'backup-1');
  const requests=readFileSync(path.join(directory,'requests.txt'),'utf8');
  assert.ok(!requests.includes('tennis-europe/cache/pointers/backup-2.json'));
  if(mode==='current')assert.ok(!requests.includes('tennis-europe/cache/pointers/backup-1.json'));
 }finally{rmSync(directory,{recursive:true,force:true})}
});
