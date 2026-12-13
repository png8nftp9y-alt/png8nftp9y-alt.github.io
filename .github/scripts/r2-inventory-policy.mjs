import {createHash} from 'node:crypto';
export const inventoryScope=env=>createHash('sha256').update(JSON.stringify([env.R2_ACCOUNT_ID,env.R2_BUCKET])).digest('hex');
export function reusableInventory(snapshot,{periodic=false,now=new Date(),scope,maxAgeMs=86400000}={}){
 if(!periodic)return null;
 const meta=snapshot?.r2?.inventory,s=snapshot?.r2?.structure,age=+now-Date.parse(meta?.checkedAt);
 if(meta?.scope!==scope||!Number.isFinite(age)||age<0||age>=maxAgeMs||s?.success!==true||!Number.isSafeInteger(s.objects)||s.objects<0||!Number.isSafeInteger(s.bytes)||s.bytes<0||!Number.isInteger(s.pages)||s.pages<1||!s.prefixes||typeof s.prefixes!=='object'||Array.isArray(s.prefixes))return null;
 const rows=Object.values(s.prefixes);if(rows.some(r=>!Number.isSafeInteger(r.objects)||r.objects<0||!Number.isSafeInteger(r.bytes)||r.bytes<0)||rows.reduce((n,r)=>n+r.objects,0)!==s.objects||rows.reduce((n,r)=>n+r.bytes,0)!==s.bytes)return null;
 return {structure:s,inventory:{checkedAt:meta.checkedAt,scope,mode:'reused',maxAgeHours:24}};
}
export async function resolveInventory({periodic=false,scope,readPrevious,scan,now=()=>new Date(),onCacheError=()=>{}}){
 if(periodic)try{const cached=reusableInventory(await readPrevious(),{periodic:true,scope,now:now()});if(cached)return cached;}catch{onCacheError();}
 return {structure:await scan(),inventory:{checkedAt:now().toISOString(),scope,mode:'full',maxAgeHours:24}};
}
