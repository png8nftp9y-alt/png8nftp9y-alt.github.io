// Read-only: correlate analytics operation names/statuses with official R2 billing meters.
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN,billing=process.env.CLOUDFLARE_BILLING_READ_TOKEN||token;
if(!account||!token)throw Error('cloudflare_credentials_missing');
const now=new Date(),end=now.toISOString().slice(0,10),start=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),15));if(now<start)start.setUTCMonth(start.getUTCMonth()-1);
const from=start.toISOString().slice(0,10);
async function request(url,readToken,body){const response=await fetch(url,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+readToken,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});const json=await response.json();return{httpStatus:response.status,success:response.ok&&json.success!==false&&!json.errors?.length,json};}
const query=`query($accountTag:String!,$from:Date!,$to:Date!){viewer{accounts(filter:{accountTag:$accountTag}){r2OperationsAdaptiveGroups(limit:10000,filter:{date_geq:$from,date_leq:$to}){dimensions{date actionType actionStatus responseStatusCode}sum{requests}}}}}`;
const analytics=await request('https://api.cloudflare.com/client/v4/graphql',token,{query,variables:{accountTag:account,from,to:end}});
const rows=analytics.json.data?.viewer?.accounts?.[0]?.r2OperationsAdaptiveGroups;
const target=new Set(['GetBucketNotificationConfiguration','GetBucketSippyConfiguration']);
const operations=(rows||[]).filter(r=>target.has(r.dimensions?.actionType)).map(r=>({...r.dimensions,requests:Number(r.sum?.requests||0)}));
const counts=new Map();for(const r of rows||[]){const key=r.dimensions.actionType;counts.set(key,(counts.get(key)||0)+Number(r.sum?.requests||0));}
const meters=[];const attempts=[];
for(const path of ['/billable/usage?from='+from+'&to='+end,'/billable-usage']){
 const result=await request('https://api.cloudflare.com/client/v4/accounts/'+account+path,billing);
 const raw=Array.isArray(result.json.result)?result.json.result:[];
 const r2=raw.filter(r=>/\br2\b/i.test([r.ServiceName,r.ServiceFamilyName,r.ChargeDescription,r.x_ProductFamilyName,r.x_BillableMetricName].filter(Boolean).join(' ')));
 attempts.push({endpoint:path.split('?')[0],httpStatus:result.httpStatus,success:result.success,r2Rows:r2.length});
 for(const r of r2){const out={source:path.split('?')[0]};for(const k of ['ServiceName','ServiceFamilyName','ChargeDescription','x_ProductFamilyName','x_BillableMetricName','ConsumedQuantity','ConsumedUnit','PricingQuantity','PricingUnit','BillingPeriodStart','BillingPeriodEnd','ChargePeriodStart','ChargePeriodEnd'])if(r[k]!=null)out[k]=r[k];meters.push(out);}
 if(result.success&&r2.length)break;
}
const report={window:{from,to:end},analytics:{success:analytics.success,httpStatus:analytics.httpStatus,rowCount:rows?.length??null,possiblyTruncated:rows?.length===10000},operations,actionTotals:[...counts].map(([action,requests])=>({action,requests})),billingAttempts:attempts,officialR2Meters:meters,note:'No automatic A/B/free assignment: compare the same completed charge period and consumed units; pricing quantities may represent only paid overage. Status alone does not establish billing class.'};
console.log('R2_BILLING_CLASS_EVIDENCE='+JSON.stringify(report));
if(!analytics.success||!Array.isArray(rows)||rows.length===10000||!meters.length)process.exitCode=2;
