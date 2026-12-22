"""Production MV3/native socket regression: focus-restored draft is preserved, unknown durable."""
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
source=(ROOT/'scripts/agent_fill_smoke.py').read_text()
start=source.index("    result=agent('xhs.draft.fill'")
end=source.index('    # Synthetic legacy persisted unknown',start)
source=source[:start]+'''    page.evaluate("""()=>document.querySelector('.tiptap').addEventListener('focus',()=>{document.querySelector('.tiptap').textContent='用户在焦点回调恢复的旧稿';document.body.dataset.focusDraft='restored';})""")
    before=call({'type':'list'})['state']['tasks'][0]
    result=agent('xhs.draft.fill',{'authorizationId':aid,'preview':preview['preview']},False)
    assert page.locator('body').get_attribute('data-focus-draft')=='restored'
    assert page.locator('.tiptap').inner_text()=='用户在焦点回调恢复的旧稿'
    assert page.locator('input[placeholder]').input_value()=='合成单篇不发布'
    t=call({'type':'list'})['state']['tasks'][0]
    assert t['xhs']['attempt']['result']=='unknown' and t['status']=='submission_unknown',t
    assert t['receipt'] is None and t['agentAuthorization']['id']==aid
    attempt=t['xhs']['attempt']
    assert attempt['mediaBaseline'] and attempt['imageDigest'] and attempt['id']
    agent('xhs.draft.fill',{'authorizationId':aid,'preview':preview['preview']},False)
    panel.reload();panel.wait_for_selector('#tasks')
    assert call({'type':'list'})['state']['tasks'][0]==t
    print(json.dumps({'result':'PASS','focusDraft':'preserved','nativeOk':result['ok'],'attemptResult':attempt['result'],'status':t['status'],'attemptId':attempt['id']},ensure_ascii=False))
'''+source[end:]
# Retain the real stop/wake + cross-alias lock assertions, without altering unknown evidence.
source=source.replace("t.status='submission_unknown';t.xhs.attempt.result='unknown';t.xhs.attempt.stage='result_unknown';t.platformAccountId=t.accountProfileId;",'')
source=source.replace("'actual fixed adapter image upload+full form readback'","'focus restored draft preserved; native refusal and durable unknown'")
assert "page.evaluate" in source
exec(compile(source,str(ROOT/'scripts/agent_fill_smoke.py'),'exec'),{'__name__':'__main__','__file__':str(ROOT/'scripts/agent_fill_smoke.py')})
