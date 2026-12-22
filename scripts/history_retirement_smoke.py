"""Isolated real MV3/native retirement; no daily browser or platform requests."""
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
source=(ROOT/'scripts/agent_fill_smoke.py').read_text()
start=source.index("    agent('xhs.media.put'")
end=source.index('   finally:ctx.close()',start)
source=source[:start]+'''    ids={
     'ea51f41a-6610-4c40-9a38-fd603bc74db7':'真机适配测试稿2',
     'cf07161b-1e96-4c90-bb09-033b5db5f163':'真机适配测试稿',
     'aa4259a3-9e98-4d91-b202-8c98f991fb06':'单插件集成流程测试',
     '388b8960-3c87-4b2c-98f4-df4fb1f0f0c1':'真机适配测试稿3'}
    # Synthetic historical fixtures exclusively in a fresh scratch profile.
    panel.evaluate("""async ids=>{const tasks=Object.entries(ids).map(([id,title])=>({id,title,platform:'xhs',account:'personal',body:'synthetic '+id,revision:1,status:'handed_off',confirmation:null,receipt:null,log:[{event:'original'}],xhs:{attempt:{id:'attempt-'+id,result:'form_readback'}}}));await chrome.storage.local.set({queue:{version:4,tasks,archives:[],profiles:[],proposals:[],testPaused:true,retirements:[]}});} """,ids)
    original=call({'type':'list'})['state']
    authorization={'intent':'retire_test_history','scope':'four_named_xhs_tests','userInstruction':'合成授权，仅放弃这四个本地测试会话；远端未知'}
    agent('xhs.history.retire',{'planId':'invented'},False)
    plan=agent('xhs.history.prepare',{'authorization':authorization})
    assert 'backupPayload' not in plan
    files=list((runtime/'history-backups').glob('*.json'));assert len(files)==1
    assert files[0].stat().st_mode & 0o777 == 0o600
    assert (runtime/'history-backups').stat().st_mode & 0o777 == 0o700
    backup=json.loads(files[0].read_text());assert backup['state']==original
    assert hashlib.sha256(files[0].read_bytes()).hexdigest()==plan['backup']['digest']
    agent('xhs.history.retire',{'planId':plan['planId'],'_hostBackup':plan['backup']},False)
    # Concurrent storage change invalidates complete snapshot, no deletion.
    call({'type':'annotate','id':next(iter(ids)),'note':'并发修改使备份失效'})
    agent('xhs.history.retire',{'planId':plan['planId']},False)
    assert len(call({'type':'list'})['state']['tasks'])==4
    fresh=call({'type':'list'})['state']
    plan=agent('xhs.history.prepare',{'authorization':authorization})
    backup_file=runtime/'history-backups'/(plan['backup']['id']+'.json')
    assert json.loads(backup_file.read_text())['state']==fresh
    result=agent('xhs.history.retire',{'planId':plan['planId']})
    assert result['retiredCount']==4 and result['remoteStatus']=='remote_status_unknown'
    after=call({'type':'list'})['state'];assert not after['tasks'] and not after['archives'] and len(after['retirements'])==4
    for r in after['retirements']:
     assert r['record']==next(t for t in fresh['tasks'] if t['id']==r['taskId'])
     assert r['remoteStatus']=='remote_status_unknown' and r['kind']=='user-requested-abandonment'
    agent('xhs.history.retire',{'planId':plan['planId']},False)
    restored=call({'type':'restore','backup':{'format':'social-publish-backup','version':1,'state':fresh}})['state']
    assert not restored['tasks'] and len(restored['retirements'])==4
    call({'type':'import','tasks':[{'platform':'xhs','account':'personal','title':next(iter(ids.values())),'body':'synthetic '+next(iter(ids))}]})
    assert not call({'type':'list'})['state']['tasks']
    panel.reload();panel.wait_for_selector('#tasks')
    assert len(call({'type':'list'})['state']['retirements'])==4
    assert page.locator('input[type=file]').evaluate('(e)=>e.files.length')==0
    assert not blocked,blocked
    print(json.dumps({'result':'PASS','retiredCount':4,'backupMode':'0600','directoryMode':'0700','freshFullBackup':True,'staleRejected':True,'auditPreserved':True,'restoreResurrection':False,'platformWrites':0,'manifestOnlyAccommodation':'same host pregranted, production JS unchanged'},ensure_ascii=False))
'''+source[end:]
exec(compile(source,str(ROOT/'scripts/agent_fill_smoke.py'),'exec'),{'__name__':'__main__','__file__':str(ROOT/'scripts/agent_fill_smoke.py')})
