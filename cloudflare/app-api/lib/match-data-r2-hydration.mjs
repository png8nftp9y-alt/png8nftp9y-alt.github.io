// Resolve immutable content after SQL has selected rows. No queries, writes or fallback.
import {createMatchR2Reader,validateMatchReference,matchContentHash} from './match-data-r2-reader.mjs';
const own=(value,key)=>Object.prototype.hasOwnProperty.call(value,key);
export function createMatchPayloadHydrator(archive,warmMetrics){
 let readerPromise,active=0,failure=null;const waiting=[];
 const stop=error=>{failure??=error;for(const waiter of waiting.splice(0))waiter.reject(failure);return failure;};
 async function enter(){if(failure)throw failure;if(active>=4)await new Promise((resolve,reject)=>waiting.push({resolve,reject}));else active++;}
 function leave(){const next=waiting.shift();if(next&&!failure)next.resolve();else active--;}
 async function content(reference,expectedHash){
  await enter();
  try{if(failure)throw failure;return await readContent(reference,expectedHash);}catch(error){throw stop(error);}finally{leave();}
 }
 async function readContent(reference,expectedHash){
  const short=typeof reference==='string';if(!short)validateMatchReference(reference);
  readerPromise??=Promise.resolve().then(async()=>createMatchR2Reader(typeof archive==='function'?await archive():archive,{warmMetrics}));
  const reader=await readerPromise,row=await (short?reader.readShort(reference):reader.read(reference));
  if(expectedHash!==undefined&&(typeof expectedHash!=='string'||!/^[a-f0-9]{64}$/.test(expectedHash)||await matchContentHash(row.payload)!==expectedHash))throw Error('match_r2_payload_integrity');
  return row.payload;
 }
 async function visit(value,depth=0){
  if(typeof value==='string'){
   if(!value.includes('courtwatch-match-r2')&&!value.includes('__cwMatchR2'))return value;
   let parsed;try{parsed=JSON.parse(value);}catch{
    if(/"__cwMatchR2"\s*:|"kind"\s*:\s*"courtwatch-match-r2"/.test(value))throw Error('match_r2_payload_reference');
    return value;
   }
   const next=await visit(parsed,depth+1);
   return next===parsed?value:typeof next==='string'?next:JSON.stringify(next);
  }
  if(!value||typeof value!=='object')return value;
  if(depth>64)throw Error('match_r2_nested_limit');
  if(value.kind==='courtwatch-match-r2')return content(value);
  if(own(value,'__cwMatchR2')){
   const marker=value.__cwMatchR2;
   if(!marker||typeof marker!=='object'||Object.keys(marker).some(k=>!['reference','payloadSha256'].includes(k))||!own(marker,'payloadSha256'))throw Error('match_r2_payload_reference');
   return content(marker.reference,marker.payloadSha256);
  }
  if(Array.isArray(value)){
   const keys=Object.keys(value),changed=new Map();let cursor=0;
   const worker=async()=>{while(cursor<keys.length){if(failure)throw failure;const key=keys[cursor++];try{const next=await visit(value[key],depth+1);if(next!==value[key])changed.set(key,next);}catch(error){throw stop(error);}}};
   await Promise.all(Array.from({length:Math.min(4,keys.length)},worker));
   if(!changed.size)return value;const result=value.slice();
   for(const [key,next]of changed)Object.defineProperty(result,key,{value:next,enumerable:true,writable:true,configurable:true});
   return result;
  }
  let result=value;
  for(const key of Object.keys(value)){
   const next=await visit(value[key],depth+1);
   if(next!==value[key]){if(result===value)result=Array.isArray(value)?value.slice():{...value};Object.defineProperty(result,key,{value:next,enumerable:true,writable:true,configurable:true});}
  }
  return result;
 }
 return visit;
}
// Proxy native methods with their native receiver. batch unwraps prepared statements.
export function matchPayloadReadDb(binding,archive,{hydrate=createMatchPayloadHydrator(archive)}={}){
 if(!binding)return binding;
 const native=new WeakMap();
 function statement(target){
  const proxy=new Proxy(target,{get(object,key){
   const value=Reflect.get(object,key,object);
   if(typeof value!=='function')return value;
   if(key==='bind')return(...args)=>statement(value.apply(object,args));
   if(['all','first','raw','run'].includes(key))return async(...args)=>hydrate(await value.apply(object,args));
   return value.bind(object);
  }});native.set(proxy,target);return proxy;
 }
 return new Proxy(binding,{get(object,key){
  const value=Reflect.get(object,key,object);
  if(typeof value!=='function')return value;
  if(key==='prepare')return(...args)=>statement(value.apply(object,args));
  if(key==='batch')return async(statements,...args)=>hydrate(await value.call(object,statements.map(s=>native.get(s)||s),...args));
  if(key==='withSession')return(...args)=>matchPayloadReadDb(value.apply(object,args),archive,{hydrate});
  return value.bind(object);
 }});
}
