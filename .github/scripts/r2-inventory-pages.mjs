// Bound each AWS CLI response. Never certify partial inventory as an empty bucket.
function* inventoryPages(onPage=()=>{}){
 const objects=[],tokens=new Set();let token,pages=0;
 while(true){
  let page;try{page=yield token}catch{return {success:false,reason:'list_failed',pagesRead:pages,objectsRead:objects.length};}
  if(!page||typeof page!=='object'||Array.isArray(page)||typeof page.IsTruncated!=='boolean'||page.Contents!=null&&!Array.isArray(page.Contents))return {success:false,reason:'invalid_list_page',pagesRead:pages,objectsRead:objects.length};
  const rows=page.Contents||[];
  if(rows.some(row=>!row||typeof row.Key!=='string'||!Number.isSafeInteger(row.Size)||row.Size<0))return {success:false,reason:'invalid_list_object',pagesRead:pages,objectsRead:objects.length};
  for(const row of rows)objects.push({Key:row.Key,Size:row.Size,ETag:row.ETag});
  pages++;onPage({pages,objects:objects.length});
  if(!page.IsTruncated)return {success:true,objects,pages};
  const next=page.NextContinuationToken;
  if(typeof next!=='string'||!next||tokens.has(next))return {success:false,reason:'invalid_list_continuation',pagesRead:pages,objectsRead:objects.length};
  tokens.add(next);token=next;
 }
}

export function listR2Inventory(aws,bucket,{failure=result=>({status:result.status??null,errorCode:result.error?.code||null,signal:result.signal||null}),onPage=()=>{}}={}){
 const iterator=inventoryPages(onPage);let step=iterator.next();
 while(!step.done){const args=['s3api','list-objects-v2','--bucket',bucket,'--max-keys','1000','--no-paginate','--output','json'];if(step.value)args.push('--continuation-token',step.value);const r=aws(args);
  if(r.status!==0)return {...iterator.throw(Error()).value,...failure(r)};
  let page;try{page=JSON.parse(r.stdout)}catch{return {...iterator.throw(Error()).value,reason:'invalid_list_json'}}
  step=iterator.next(page);
 }return step.value;
}
export async function listR2InventoryAsync(readPage,{onPage=()=>{}}={}){
 const iterator=inventoryPages(onPage);let step=iterator.next();
 while(!step.done){let page;try{page=await readPage(step.value)}catch{return iterator.throw(Error()).value}step=iterator.next(page)}return step.value;
}
