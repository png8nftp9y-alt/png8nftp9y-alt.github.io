// R2 metadata/list/get only. No D1 token, SQL, rewrite or reset.
import fs from 'node:fs/promises';import {execFileSync} from 'node:child_process';
import {privateR2Client} from '../lib/private-r2-client.mjs';import {verifyMatchR2Reads} from '../lib/match-data-r2-readiness.mjs';
const report={startedAt:new Date().toISOString(),status:'running',d1Reads:0,d1Writes:0,r2Writes:0,cutoverAuthorized:false},save=async()=>{await fs.writeFile('match-data-r2-reads-report.json',JSON.stringify(report,null,2)+'\n');console.log('MATCH_DATA_R2_READS='+JSON.stringify(report));};
try{
 const script=`import os,json,boto3
client=boto3.client('s3',endpoint_url='https://'+os.environ['R2_ACCOUNT_ID']+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['R2_ACCESS_KEY_ID'],aws_secret_access_key=os.environ['R2_SECRET_ACCESS_KEY'],region_name='auto')
result={}
for table in ['matches','results','schedules','match_participants']:
 page=client.list_objects_v2(Bucket=os.environ['R2_BUCKET'],Prefix='match-data/v1/objects/'+table+'/',MaxKeys=1)
 result[table]=[item['Key'] for item in page.get('Contents',[])]
print(json.dumps(result))`;
 const result=execFileSync('python3',['-c',script],{encoding:'utf8',timeout:120000,stdio:['ignore','pipe','pipe'],maxBuffer:32768});Object.assign(report,await verifyMatchR2Reads({archive:privateR2Client(),legacyKeys:JSON.parse(result),onProgress:async p=>{Object.assign(report,p);await save();}}));report.listCalls=4;
}catch(error){report.status='failed';report.error=error.message?.startsWith('match_')?error.message:'match_read_validation_failed';process.exitCode=1;}
finally{report.finishedAt=new Date().toISOString();await save();}
