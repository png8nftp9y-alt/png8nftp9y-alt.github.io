import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
export function persistentInventoryClient({launch=spawn,env=process.env,timeoutMs=12*60*1000}={}){
 const child=launch('python3',[fileURLToPath(new URL('./r2-inventory-client.py',import.meta.url))],{env,stdio:['pipe','pipe','pipe']});
 let pending,closed=false,fatal;
 const fail=reason=>{fatal=reason;if(pending){pending.reject(Error(reason));pending=null}};
 const lines=createInterface({input:child.stdout});
 lines.on('line',line=>{if(!pending){fail('r2_inventory_unexpected_response');return}const p=pending;pending=null;try{if(Buffer.byteLength(line)>16*1024*1024)throw Error();const page=JSON.parse(line);if(page.inventoryError)throw Error();p.resolve(page)}catch{p.reject(Error('r2_inventory_invalid_response'))}});
 child.stderr.on('data',()=>{});child.on('error',()=>fail('r2_inventory_client_failed'));child.stdin.on('error',()=>fail('r2_inventory_client_failed'));child.on('exit',()=>{closed=true;fail('r2_inventory_client_exited')});
 const timer=setTimeout(()=>{fail('r2_inventory_timeout');child.kill()},timeoutMs);timer.unref();
 return{async page(token){if(fatal||closed)throw Error(fatal||'r2_inventory_client_closed');if(pending)throw Error('r2_inventory_concurrent_request');return new Promise((resolve,reject)=>{pending={resolve,reject};child.stdin.write(JSON.stringify({continuationToken:token})+'\n')})},close(){clearTimeout(timer);lines.close();child.stdin.end();if(!closed)child.kill()}};
}
