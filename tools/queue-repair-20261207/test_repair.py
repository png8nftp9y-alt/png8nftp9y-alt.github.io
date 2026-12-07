import importlib.util
import json
from pathlib import Path
import tempfile
import io
from contextlib import redirect_stdout
import unittest
from unittest.mock import patch

spec=importlib.util.spec_from_file_location('repair',Path(__file__).with_name('repair.py'))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
T={'id':1,'workflow_id':2,'name':'Fixture','created_at':'2026-12-07T19:20:32Z'}
Q={**T,'status':'queued'}
J={'total_count':0,'jobs':[]}
class Mock:
 def __init__(self,items):self.items=iter(items);self.posts=[]
 def __call__(self,path,method='GET'):
  if method=='POST':self.posts.append(path)
  x=next(self.items)
  return x if isinstance(x,tuple) else (200,x,'test-request-id')
class RepairTests(unittest.TestCase):
 def test_running_preserved(self):
  a=Mock([{**Q,'status':'in_progress'}]);self.assertEqual(m.repair(T,a)['action'],'preserved');self.assertEqual(a.posts,[])
 def test_any_created_job_preserved(self):
  a=Mock([Q,{'total_count':1,'jobs':[{'status':'queued'}]}]);self.assertEqual(m.repair(T,a)['action'],'preserved');self.assertEqual(a.posts,[])
 def test_changed_identity_preserved(self):
  a=Mock([{**Q,'workflow_id':99},J]);self.assertEqual(m.repair(T,a)['action'],'preserved');self.assertEqual(a.posts,[])
 def test_race_preserved(self):
  a=Mock([Q,J,{**Q,'status':'in_progress'},J]);self.assertEqual(m.repair(T,a)['action'],'preserved');self.assertEqual(a.posts,[])
 def test_normal_accepted_never_forces(self):
  a=Mock([Q,J,Q,J,(202,{},'ok')]);self.assertEqual(m.repair(T,a)['action'],'cancel_accepted');self.assertEqual(a.posts,['/actions/runs/1/cancel'])
 def test_force_after_rejection(self):
  a=Mock([Q,J,Q,J,(409,{'message':'stuck'},'normal'),Q,J,(202,{},'force')]);self.assertEqual(m.repair(T,a)['action'],'force_cancel_accepted');self.assertEqual(a.posts,['/actions/runs/1/cancel','/actions/runs/1/force-cancel'])
 def test_denied_permission_not_retried(self):
  a=Mock([Q,J,Q,J,(403,{'message':'permission'},'normal')]);self.assertEqual(m.repair(T,a)['action'],'cancel_rejected');self.assertEqual(len(a.posts),1)
 def test_force_rejection_produces_support_evidence_and_failure(self):
  a=Mock([Q,J,Q,J,(409,{'message':'stuck'},'r1'),Q,J,(409,{'message':'Cannot cancel a workflow run that has not been queued yet'},'r2'),Q])
  with tempfile.TemporaryDirectory() as d, patch.dict(m.os.environ,{},clear=True), redirect_stdout(io.StringIO()):
   self.assertEqual(m.run(a,[T],d),1)
   report=json.loads((Path(d)/'report.json').read_text());self.assertEqual(report['unresolved'],1)
   text=(Path(d)/'github-support.md').read_text();self.assertIn('force-cancel: HTTP 409',text);self.assertIn('r2',text)
if __name__=='__main__':unittest.main()
