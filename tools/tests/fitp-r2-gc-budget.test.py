import unittest,tempfile,os,json,gzip,subprocess,shutil
from pathlib import Path
SCRIPT=Path(__file__).resolve().parents[2]/'src/v3/fitp-r2-cache.sh'
FAKE='''#!/usr/bin/env python3
import os,sys,json,shutil
from pathlib import Path
a=sys.argv[3:];root=Path(os.environ['FAKE_R2']);log=Path(os.environ['FAKE_LOG'])
with log.open('a') as f:f.write(json.dumps(a)+'\\n')
def local(s):return root/s.split('/',3)[3] if s.startswith('s3://') else Path(s)
if a[:2]==['s3','cp']:
 source,target=local(a[2]),local(a[3])
 if not source.exists():sys.exit(1)
 target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(source,target)
elif a[:2]==['s3api','delete-object']:
 (root/a[a.index('--key')+1]).unlink(missing_ok=True);print('{}')
elif a[:2]==['s3api','list-objects-v2']:
 prefix=a[a.index('--prefix')+1];print(json.dumps({'Contents':[{'Key':str(p.relative_to(root))} for p in (root/prefix).rglob('*') if p.is_file()]}))
elif a[:2]==['s3','rm']:shutil.rmtree(local(a[2]),ignore_errors=True)
else:sys.exit(2)
'''
class Budget(unittest.TestCase):
 def run_case(self,event='push',break_readback=False):
  with tempfile.TemporaryDirectory() as d:
   root=Path(d);remote=root/'r2';bin=root/'bin';bin.mkdir();aws=bin/'aws';aws.write_text(FAKE);aws.chmod(0o755)
   history=root/'history';history.mkdir();names=['fitp_participant_cache.json.gz','fitp_membership_index.json.gz']
   for name in names:(history/name).write_bytes(gzip.compress(b'new data'))
   pointers=remote/'fitp/cache/pointers';pointers.mkdir(parents=True)
   for slot,h in [('current','a'),('backup-1','b'),('backup-2','c')]:
    (pointers/(slot+'.json')).write_text(json.dumps({'generation':h*64}))
    target=remote/'fitp/cache/generations'/(h*64);target.mkdir(parents=True)
    for name in names:(target/name).write_bytes(b'old')
   orphan=remote/'fitp/cache/generations'/('d'*64);orphan.mkdir();(orphan/names[0]).write_bytes(b'orphan')
   env={**os.environ,'PATH':str(bin)+os.pathsep+os.environ['PATH'],'R2_ACCOUNT_ID':'account','R2_BUCKET':'bucket','FAKE_R2':str(remote),'FAKE_LOG':str(root/'calls'),'GITHUB_EVENT_NAME':event}
   subprocess.run(['bash',str(SCRIPT),'publish'],cwd=root,env=env,check=True,capture_output=True)
   calls=[json.loads(l) for l in (root/'calls').read_text().splitlines()]
   generations={p.name for p in (remote/'fitp/cache/generations').iterdir() if any(p.iterdir())};return calls,generations
 def test_normal_publish_has_no_list_and_deletes_only_displaced_backup(self):
  calls,generations=self.run_case();self.assertFalse(any(c[:2]==['s3api','list-objects-v2'] for c in calls));self.assertEqual(sum(c[:2]==['s3api','delete-object'] for c in calls),2)
  self.assertNotIn('c'*64,generations);self.assertIn('a'*64,generations);self.assertIn('b'*64,generations);self.assertIn('d'*64,generations)
 def test_weekly_run_still_sweeps_orphans_and_keeps_three_generations(self):
  calls,generations=self.run_case('schedule');self.assertEqual(sum(c[:2]==['s3api','list-objects-v2'] for c in calls),1);self.assertEqual(len(generations),3);self.assertNotIn('d'*64,generations)
if __name__=='__main__':unittest.main()
