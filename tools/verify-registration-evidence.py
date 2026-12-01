"""Read-only evidence: three R2 current snapshots and indexed D1 profile reads.
Never treats a capture timestamp as an official registration date.
"""
import datetime as dt
import gzip
import json
import os
import re
import urllib.request
from zoneinfo import ZoneInfo


def official_day(value):
    value = str(value or '')
    if re.match(r'^\d{4}-\d{2}-\d{2}', value):
        return value[:10]
    m = re.match(r'^(\d{2})/(\d{2})/(\d{4})', value)
    return f'{m[3]}-{m[2]}-{m[1]}' if m else None


def candidates(cache, circuit, day):
    rows = []
    if circuit == 'itf':
        snapshots = [(p, p) for p in cache.get('participants', [])]
    else:
        snapshots = ((s, p) for s in cache.get('tournaments', {}).values() for p in s.get('participants', []))
    for s, p in snapshots:
        if circuit == 'fitp' and official_day(p.get('subscriptionDate')) != day:
            continue
        if circuit != 'fitp' and (str(s.get('startDate', ''))[:10] < day or p.get('withdrawn') or str(p.get('code', p.get('acceptanceCode', ''))).upper() == 'W' or 'withdraw' in str(p.get('entryStatus', '')).lower()):
            continue
        native = p.get('membershipCard') if circuit == 'fitp' else p.get('participantId') if circuit == 'tennis-europe' else p.get('worldTennisId') or p.get('id') or p.get('playerId')
        if not native:
            continue
        row = dict(circuit=circuit, nativeId=str(native), player=p.get('full1') or p.get('playerName') or p.get('name'), competitionId=s.get('competitionId'), tournament=s.get('tournamentName'), startDate=s.get('startDate'), endDate=s.get('endDate'), location=s.get('location'), sourceUrl=s.get('sourceUrl') or s.get('acceptanceListUrl') or s.get('tournamentUrl'), officialRegistrationDate=p.get('subscriptionDate') if circuit == 'fitp' else None, acquiredAt=s.get('fetchedAt') or s.get('capturedAt') or p.get('observedAt'), category=p.get('draw') or p.get('event'), acceptanceCode=p.get('code') or p.get('acceptanceCode'), acceptancePosition=p.get('position', p.get('acceptancePosition')))
        country=str(p.get('countryCode') or p.get('nationalityCode') or p.get('country') or '').upper()
        rows.append((0 if country in ('ITA','ITALY') else 1, str(s.get('startDate','')), row))
    rows.sort(key=lambda x:(0 if str(x[2].get('startDate') or '')[:10] >= day else 1,x[0],x[1],str(x[2]['player'])))
    return [r[2] for r in rows[:3]]


def read_profile(circuit, native_id):
    import subprocess
    result=subprocess.run(['node','tools/read-registration-profile.mjs',circuit,native_id],check=True,capture_output=True,text=True)
    found=json.loads(result.stdout)
    if not found:
        return None, None
    return json.loads(found['payload']), found['updated_at']


def main():
    import boto3
    day=os.environ.get('EVIDENCE_DAY','2026-11-30')
    dt.date.fromisoformat(day)
    client=boto3.client('s3',endpoint_url='https://'+os.environ['R2_ACCOUNT_ID']+'.r2.cloudflarestorage.com',region_name='auto',aws_access_key_id=os.environ['R2_ACCESS_KEY_ID'],aws_secret_access_key=os.environ['R2_SECRET_ACCESS_KEY'])
    def get(key):
        return client.get_object(Bucket=os.environ['R2_BUCKET'],Key=key)['Body'].read()
    report={'day':day,'generatedAt':dt.datetime.now(dt.timezone.utc).isoformat(),'readOnly':True,'circuits':{}}
    for circuit,prefix,file in [('fitp','fitp/cache','fitp_participant_cache.json.gz'),('tennis-europe','tennis-europe/cache','tennis_europe_participant_cache.json.gz'),('itf','itf/database','itf_participant_cache.json.gz')]:
        pointer=json.loads(get(prefix+'/pointers/current.json'))
        generation=pointer['generation']
        if not re.fullmatch('[a-f0-9]{64}',generation):
            raise RuntimeError('invalid_generation')
        cache=json.loads(gzip.decompress(get(prefix+'/generations/'+generation+'/'+file)))
        selected=candidates(cache,circuit,day)
        del cache
        for row in selected:
            payload,updated=read_profile(circuit,row['nativeId'])
            matching=[t for t in (payload or {}).get('tournaments',[]) if str(t.get('competitionId','')).upper()==str(row['competitionId']).upper()]
            row['d1UpdatedAt']=updated
            row['presentInD1']=bool(matching)
            row.pop('nativeId')
            print('REGISTRATION_EVIDENCE '+json.dumps(row,ensure_ascii=False),flush=True)
        report['circuits'][circuit]={'generation':generation,'pointerAt':pointer.get('createdAt'),'candidates':selected}
    payload,updated=read_profile('fitp','9884776584')
    cancelled='E604F026-4D84-4948-8F71-94AB0617538E'
    report['cancellation']={'player':'Gregorio Puccio','competitionId':cancelled,'profileFound':payload is not None,'stillInD1':any(str(t.get('competitionId','')).upper()==cancelled for t in (payload or {}).get('tournaments',[])),'d1UpdatedAt':updated,'lastPresentSourceSha':'073df95c0716d35e8be978b4a549e2690da4e6ba','firstAbsentSourceSha':'d64690e5f8e97980d731429f7178ce20870a1d1a'}
    print('CANCELLATION_EVIDENCE '+json.dumps(report['cancellation']),flush=True)
    os.makedirs('/tmp/courtwatch-evidence',exist_ok=True)
    with open('/tmp/courtwatch-evidence/registration-evidence.json','w') as f:
        json.dump(report,f,ensure_ascii=False,indent=2)


if __name__ == '__main__':
    main()
