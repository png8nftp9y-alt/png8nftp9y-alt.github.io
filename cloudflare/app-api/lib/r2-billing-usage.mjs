// Official consumed quantities, not paid-overage PricingQuantity or inferred action classes.
const finite=v=>(typeof v==='number'||typeof v==='string')&&String(v).trim()!==''&&Number.isFinite(Number(v))&&Number(v)>=0;
export function r2BillingUsage(response,{now=new Date(),window,source='cloudflare_billable_usage'}={}){
 const base={source,status:'unavailable',reason:'billing_api_unavailable'};
 if(!response?.success||!Array.isArray(response.result))return {...base,reason:[401,403].includes(response?.status)?'billing_read_required':base.reason};
 const start=+new Date(window.start),end=+new Date(window.end);if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return {...base,reason:'billing_period_unverified'};
 const groups={classA:[],classB:[]};
 for(const row of response.result){
  const name=[row.ServiceName,row.ServiceFamilyName,row.x_ProductFamilyName,row.x_BillableMetricName,row.ChargeDescription].filter(Boolean).join(' ');
  if(!/\br2\b/i.test(name)||! /class\s*[ab]\b/i.test(name))continue;
  const from=Date.parse(row.ChargePeriodStart),to=Date.parse(row.ChargePeriodEnd),period=Date.parse(row.BillingPeriodStart);
  if(Number.isFinite(to)&&to<=start)continue; // Previous billing cycle is returned by the legacy endpoint.
  const kind=/class\s*a\b/i.test(name)?'classA':'classB';
  const unit=String(row.ConsumedUnit||(/usage measured in Count\b/i.test(row.ChargeDescription||'')?'Count':'')).trim().toLowerCase();
  if(period!==start||!Number.isFinite(from)||!Number.isFinite(to)||from<start||to>end||to>+now||to<=from||to-from!==86400000||new Date(from).toISOString().slice(11)!=='00:00:00.000Z'||!['count','requests','operations'].includes(unit)||!finite(row.ConsumedQuantity))return {...base,reason:'billing_meter_invalid'};
  groups[kind].push({from,to,total:Number(row.ConsumedQuantity)});
 }
 if(!groups.classA.length||!groups.classB.length)return {...base,reason:'billing_meters_not_reported'};
 const daily=new Map(),classes={};let asOf=null;
 for(const [kind,limit] of [['classA',1e6],['classB',1e7]]){
  const rows=groups[kind].sort((a,b)=>a.from-b.from);let cursor=start,total=0;
  for(const row of rows){if(row.from!==cursor)return {...base,reason:'billing_period_incomplete_or_duplicate'};cursor=row.to;total+=row.total;const date=new Date(row.from).toISOString().slice(0,10);if(!daily.has(date))daily.set(date,{date});daily.get(date)[kind]=row.total;}
  if(asOf!==null&&cursor!==asOf)return {...base,reason:'billing_classes_different_periods'};asOf=cursor;
  const elapsed=(cursor-start)/864e5,cycleDays=(end-start)/864e5,projected=total/elapsed*cycleDays,stale=+now-cursor>72*36e5;
  classes[kind]={kind:'counter',total,limit,projected:Math.round(projected),utilization:total/limit,projectedUtilization:projected/limit,last24hBudget:Math.max(0,limit-total)/Math.max(1,(end-cursor)/864e5),dailyAverage:total/elapsed,status:total>limit?'red':stale?'yellow':projected<=limit*.8?'green':projected<=limit?'yellow':'red'};
 }
 return {source,status:'available',reason:null,...classes,asOf:new Date(asOf).toISOString(),cycle:{start:new Date(start).toISOString().slice(0,10),end:new Date(end).toISOString().slice(0,10)},daily:[...daily.values()],classificationComplete:true};
}
export async function readR2BillingUsage(read,options){
 const from=new Date(options.window.start).toISOString().slice(0,10),to=options.now.toISOString().slice(0,10);const attempts=[];let report;
 for(const [source,path] of [['cloudflare_metered_usage_v2','/billable/usage?from='+from+'&to='+to],['cloudflare_billable_usage','/billable-usage']]){
  let response;try{response=await read(path);}catch{response={success:false,status:null};}
  report=r2BillingUsage(response,{...options,source});attempts.push({source,httpStatus:response?.status??null,reason:report.reason});if(report.status==='available')return {...report,attempts};
 }
 return {...report,attempts};
}
