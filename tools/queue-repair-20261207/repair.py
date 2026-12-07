#!/usr/bin/env python3
"""One-off cancellation of an immutable, reviewed set of unstarted Actions runs."""
import json
import os
from pathlib import Path
import urllib.error
import urllib.request

REPO = 'png8nftp9y-alt/png8nftp9y-alt.github.io'
BASE = 'https://api.github.com/repos/' + REPO


def api(path, method='GET'):
    headers = {'Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'CourtWatch-One-Off-Queue-Repair','Authorization':'Bearer '+os.environ['GH_TOKEN']}
    req=urllib.request.Request(BASE+path,headers=headers,method=method,data=b'{}' if method=='POST' else None)
    try:
        with urllib.request.urlopen(req,timeout=25) as r:
            body=r.read();return r.status,json.loads(body) if body else {},r.headers.get('X-GitHub-Request-Id','')
    except urllib.error.HTTPError as e:
        try:body=json.loads(e.read())
        except Exception:body={'message':'HTTP error'}
        return e.code,{'message':str(body.get('message',''))[:1000]},e.headers.get('X-GitHub-Request-Id','')
    except (urllib.error.URLError,TimeoutError):
        # Never retry a mutation whose outcome could be uncertain.
        raise RuntimeError('Network failure; request not automatically repeated') from None


def read(api_call,path):
    code,data,_=api_call(path)
    if code!=200:raise RuntimeError('GET failed: HTTP '+str(code)+' '+str(data.get('message','')))
    return data


def eligible(target,run,jobs):
    return all(run.get(k)==target[k] for k in ('id','workflow_id','name','created_at')) and run.get('status')=='queued' and jobs.get('total_count')==0 and jobs.get('jobs')==[]


def repair(target,api_call=api):
    path='/actions/runs/'+str(target['id'])
    run=read(api_call,path)
    row={'id':target['id'],'name':target['name'],'url':'https://github.com/'+REPO+path,'attempts':[]}
    if run.get('status')!='queued':return dict(row,action='preserved',status=run.get('status'),conclusion=run.get('conclusion'))
    jobs=read(api_call,path+'/jobs?per_page=1')
    if not eligible(target,run,jobs):return dict(row,action='preserved',reason='identity_changed_or_jobs_exist')
    # Recheck immediately before the cancellation; no running job is targeted.
    if not eligible(target,read(api_call,path),read(api_call,path+'/jobs?per_page=1')):
        return dict(row,action='preserved',reason='started_or_changed')
    code,data,request_id=api_call(path+'/cancel','POST')
    row['attempts'].append({'endpoint':'cancel','http':code,'message':data.get('message',''),'requestId':request_id})
    if code in (202,204):return dict(row,action='cancel_accepted')
    if code not in (409,500,502,503):return dict(row,action='cancel_rejected')
    # A rejected normal cancellation is the documented prerequisite for force-cancel.
    if not eligible(target,read(api_call,path),read(api_call,path+'/jobs?per_page=1')):
        return dict(row,action='preserved',reason='changed_before_force')
    code,data,request_id=api_call(path+'/force-cancel','POST')
    row['attempts'].append({'endpoint':'force-cancel','http':code,'message':data.get('message',''),'requestId':request_id})
    return dict(row,action='force_cancel_accepted' if code in (202,204) else 'force_cancel_rejected')


def run(api_call=api,targets=None,output=None):
    targets=targets if targets is not None else json.loads(Path(__file__).with_name('targets.json').read_text())
    output=Path(output or 'artifacts/github-queue-repair-20261207');output.mkdir(parents=True,exist_ok=True)
    results=[]
    for t in targets:
        try:r=repair(t,api_call)
        except Exception as e:r={'id':t['id'],'name':t['name'],'action':'error','reason':str(e),'url':'https://github.com/'+REPO+'/actions/runs/'+str(t['id'])}
        results.append(r);print(json.dumps(r),flush=True)
    # One final verification pass, after all commands. No sleep/poll/repeated force calls.
    unresolved=[]
    for r in results:
        if r['action']=='preserved':continue
        try:
            current=read(api_call,'/actions/runs/'+str(r['id']))
            r['finalStatus']=current.get('status');r['finalConclusion']=current.get('conclusion')
            if current.get('status')!='completed':unresolved.append(r)
        except Exception as e:
            r['verificationError']=str(e);unresolved.append(r)
    (output/'report.json').write_text(json.dumps({'repository':REPO,'results':results,'unresolved':len(unresolved)},indent=2))
    text=['# CourtWatch stuck GitHub Actions runs','',f'Repository: https://github.com/{REPO}', '', 'Normal cancellation failed in GitHub UI after the 7 December 2026 Actions incident. This report includes the REST cancellation and force-cancellation responses using a repository GITHUB_TOKEN with actions:write. No workflows were disabled, no runs were deleted, and no new acquisition was dispatched.','', 'Please reconcile/clear the following unstarted run/check-suite states. The Actions API reports these as queued with no jobs.','']
    for r in unresolved:
        text += ['- '+r['url']+' — '+r['name'], '  - final status: '+str(r.get('finalStatus','unknown'))]
        for a in r.get('attempts',[]):text += ['  - '+a['endpoint']+': HTTP '+str(a['http'])+'; '+a['message']+'; request ID '+a['requestId']]
        if r.get('reason'):text+=['  - '+r['reason']]
    if not unresolved:text+=['No unresolved run remains among the operations attempted. Runs that started or changed were preserved.']
    text+='\nGitHub guidance: https://docs.github.com/en/enterprise-cloud@latest/actions/how-tos/troubleshoot-workflows#canceling-workflows\n'.splitlines()
    support='\n'.join(text)+'\n';(output/'github-support.md').write_text(support)
    summary=os.environ.get('GITHUB_STEP_SUMMARY')
    if summary:
        with open(summary,'a') as f:f.write(support)
    print('UNRESOLVED='+str(len(unresolved)))
    return 1 if unresolved else 0


if __name__=='__main__':raise SystemExit(run())
