import fs from 'node:fs/promises';import path from 'node:path';
import {createHash,createHmac,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
export const immutableReplayKey=key=>typeof key==='string'&&(/^(?:match-data\/v1\/objects|match-data\/v2\/packs)\/[a-z_]+\/[a-f0-9]{64}\.json$/.test(key)||/^opponent-profiles\/v1\/[a-f0-9]{64}\/(?:fitp|itf|tennis-europe)\/[^/]+\.json$/.test(key)||/^runtime\/documents\/v1\/[a-f0-9]{64}\/(?:dist\/v3\/[a-z0-9_]+\.json|history\/itf_official_metadata\.json)$/.test(key));
const hash=x=>createHash('sha256').update(x).digest('hex');
// Cached envelopes remain subject to the normal identity, size and digest checks.
// Only ciphertext is persisted; a cache from another bucket/key is unusable.
export function immutableReplayCache(client,{directory='',env=process.env,maxBytes=256*1024*1024,onMetrics=()=>{}}={}){
 const pending=new Map(),secret=env.R2_SECRET_ACCESS_KEY||env.AWS_SECRET_ACCESS_KEY;
 const scope=[env.R2_ACCOUNT_ID||env.CLOUDFLARE_ACCOUNT_ID,env.R2_BUCKET,env.R2_ACCESS_KEY_ID||env.AWS_ACCESS_KEY_ID].join('|');
 const key=secret?createHmac('sha256',secret).update('courtwatch-private-replay-cache-v1|'+scope).digest():null;
 const root=directory&&key?path.join(directory,hash(key)):null;let initialization=null,total=0,files=new Map(),serial=Promise.resolve();
 const emit=kind=>{try{onMetrics(kind)}catch{}};
 async function init(){if(!root)return;return initialization??=(async()=>{await fs.mkdir(root,{recursive:true,mode:0o700});for(const name of await fs.readdir(root)){if(!/^[a-f0-9]{64}\.bin$/.test(name))continue;const stat=await fs.stat(path.join(root,name));files.set(name,stat.size);total+=stat.size;}})();}
 const wrap=value=>({json:async()=>structuredClone(value)});
 async function load(objectKey){
  const file=hash(objectKey)+'.bin',location=root&&path.join(root,file);
  if(root){try{await init();const stat=await fs.stat(location);if(stat.size>8*1024*1024+64)throw Error('cache_size');const data=await fs.readFile(location);if(data.length<28)throw Error('cache_size');const decipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12));decipher.setAAD(Buffer.from(objectKey));decipher.setAuthTag(data.subarray(12,28));const text=Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]).toString('utf8');const value=JSON.parse(text);emit('hit');return wrap(value);}catch{emit('miss');}}
  emit('network');const object=await client.get(objectKey);if(!object)return null;const value=await object.json(),text=JSON.stringify(value);
  if(root&&Buffer.byteLength(text)<=8*1024*1024){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from(objectKey));const body=Buffer.concat([cipher.update(text),cipher.final()]),data=Buffer.concat([iv,cipher.getAuthTag(),body]);
   serial=serial.catch(()=>{}).then(async()=>{try{await init();if(data.length>maxBytes)return;while(total-(files.get(file)||0)+data.length>maxBytes&&files.size){const oldest=files.keys().next().value;await fs.rm(path.join(root,oldest),{force:true});total-=files.get(oldest);files.delete(oldest);}const temp=location+'.'+process.pid+'.'+randomBytes(4).toString('hex');await fs.writeFile(temp,data,{mode:0o600});await fs.rename(temp,location);total-=files.get(file)||0;files.set(file,data.length);total+=data.length;}catch{emit('write_failed');}});await serial;
  }
  return wrap(value);
 }
 return Object.freeze({async get(objectKey){if(!root||!immutableReplayKey(objectKey)){emit('network');return client.get(objectKey);}if(pending.has(objectKey)){emit('coalesced');return pending.get(objectKey);}const task=load(objectKey);pending.set(objectKey,task);try{return await task;}finally{if(pending.get(objectKey)===task)pending.delete(objectKey);}}});
}
