// Publish exact changed versions BEFORE their D1 rows become visible.
import {archiveOpponentProfile} from './opponent-profile-r2-archive.mjs';
export async function publishOpponentProfileChanges(rows,{archive,concurrency=4,onProgress=()=>{}}={}){
 if(!archive||!Array.isArray(rows)||!Number.isInteger(concurrency)||concurrency<1||concurrency>4)throw Error('opponent_publish_arguments');
 let next=0,failure=null,copied=0,bytes=0,verified=0;
 onProgress({verified:0,total:rows.length,copied:0,bytes:0});
 async function worker(){while(!failure){const i=next++;if(i>=rows.length)return;try{const result=await archiveOpponentProfile({archive,row:rows[i]});copied+=Number(result.copied);bytes+=result.bytes;verified++;if(verified%100===0||verified===rows.length)onProgress({verified,total:rows.length,copied,bytes});}catch(error){failure??=error;}}}
 await Promise.allSettled(Array.from({length:Math.min(concurrency,rows.length)},worker)).then(results=>{for(const r of results)if(r.status==='rejected')failure??=r.reason;});
 if(failure)throw failure;
 return{verified:rows.length,copied,bytes};
}
