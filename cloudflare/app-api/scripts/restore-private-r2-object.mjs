// Temporary same-job byte cache; never uploaded to Actions cache or used for pointers.
import fs from 'node:fs/promises';
import {createReadStream,createWriteStream} from 'node:fs';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {pathToFileURL} from 'node:url';
import {privateR2Client} from '../lib/private-r2-client.mjs';
const hash=value=>createHash('sha256').update(value).digest('hex');
const generationKey=key=>/^(?:fitp\/cache|itf\/database|tennis-europe\/(?:cache|oop-history|oop-live))\/generations\/[^/]+\/[^/]+$/.test(key)&&!key.split('/').includes('..');
async function fileHash(file){const digest=createHash('sha256');for await(const chunk of createReadStream(file))digest.update(chunk);return digest.digest('hex');}
export async function restorePrivateR2Object(key,output,{client,env=process.env,directory='tmp/r2-restore-cache'}={}){
 if(typeof key!=='string'||!key||!output)throw Error('restore_r2_arguments');
 client??=privateR2Client({env});
 const scope=hash([env.R2_ACCOUNT_ID||env.CLOUDFLARE_ACCOUNT_ID,env.R2_BUCKET,env.R2_ACCESS_KEY_ID||env.AWS_ACCESS_KEY_ID].join('|'));
 const cache=generationKey(key)?path.join(directory,scope,hash(key)):null;
 await fs.mkdir(path.dirname(output),{recursive:true});
 if(cache){
  try{
   const proof=await fs.readFile(cache+'.sha256','utf8');
   if(/^[a-f0-9]{64}$/.test(proof)&&await fileHash(cache)===proof){await fs.copyFile(cache,output);return {cacheHit:true,...client.metrics()};}
  }catch{}
 }
 const object=await client.get(key);if(!object)throw Error('restore_r2_object_missing');
 const temporary=output+'.'+randomBytes(8).toString('hex')+'.tmp',digest=createHash('sha256');
 try{
  const tap=new Transform({transform(chunk,encoding,callback){digest.update(chunk);callback(null,chunk);}});
  await pipeline(Readable.fromWeb(object.stream()),tap,createWriteStream(temporary,{mode:0o600}));
  await fs.rename(temporary,output);
 }catch(error){await fs.rm(temporary,{force:true});throw error;}
 if(cache){
  const temp=cache+'.'+randomBytes(8).toString('hex')+'.tmp';
  try{
   await fs.mkdir(path.dirname(cache),{recursive:true,mode:0o700});
   await fs.copyFile(output,temp);await fs.chmod(temp,0o600);await fs.rename(temp,cache);
   await fs.writeFile(cache+'.sha256',digest.digest('hex'),{mode:0o600});
  }catch{await fs.rm(temp,{force:true}).catch(()=>{});}
 }
 return {cacheHit:false,...client.metrics()};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const client=privateR2Client();
 try{const result=await restorePrivateR2Object(process.argv[2],process.argv[3],{client});console.log('R2_RESTORE='+JSON.stringify(result));}
 catch(error){console.log('R2_RESTORE='+JSON.stringify({failed:true,...client.metrics()}));console.error(error.message);process.exitCode=1;}
}
