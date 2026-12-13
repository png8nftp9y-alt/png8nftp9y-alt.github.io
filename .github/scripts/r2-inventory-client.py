"""One read-only S3 client per audit; JSON lines keep each response bounded to one page."""
import json,os,sys
import boto3
from botocore.config import Config
client=boto3.client('s3',endpoint_url='https://'+os.environ['R2_ACCOUNT_ID']+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['R2_ACCESS_KEY_ID'],aws_secret_access_key=os.environ['R2_SECRET_ACCESS_KEY'],region_name='auto',config=Config(connect_timeout=10,read_timeout=30,retries={'max_attempts':3,'mode':'standard'},max_pool_connections=2))
for line in sys.stdin:
 try:
  request=json.loads(line);args={'Bucket':os.environ['R2_BUCKET'],'MaxKeys':1000}
  if request.get('continuationToken'):args['ContinuationToken']=request['continuationToken']
  page=client.list_objects_v2(**args)
  result={'IsTruncated':page['IsTruncated'],'Contents':[{k:item[k] for k in ('Key','Size','ETag') if k in item} for item in page.get('Contents',[])]}
  if 'NextContinuationToken' in page:result['NextContinuationToken']=page['NextContinuationToken']
  print(json.dumps(result,separators=(',',':')),flush=True)
 except Exception:
  # Never emit credentials, object contents, signed URLs or SDK exception text.
  print(json.dumps({'inventoryError':'r2_list_request_failed'}),flush=True)
