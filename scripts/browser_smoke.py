"""Real isolated MV3 workbench regression. All HTTPS blocked; synthetic data only."""
import json
import os
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
def run():
 with tempfile.TemporaryDirectory(prefix='spa-v03-',dir=os.environ['TMPDIR']) as profile:
  with sync_playwright() as p:
   ctx=p.chromium.launch_persistent_context(profile,executable_path=os.environ['CHROME_BIN'],headless=True,args=[f'--disable-extensions-except={ROOT/"extension"}',f'--load-extension={ROOT/"extension"}'],permissions=['clipboard-read','clipboard-write'])
   try:
    requests=[]
    def block(r):
     requests.append(r.request.url)
     r.abort()
    ctx.route('https://**/*',block)
    worker=ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
    page=ctx.new_page();page.goto(f'chrome-extension://{worker.url.split("/")[2]}/sidepanel.html')
    page.wait_for_selector('#tasks .empty')
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    def call(m):
     r=page.evaluate('(m)=>chrome.runtime.sendMessage(m)',m)
     assert r['ok'],r
     return r
    page.get_by_role('button',name='新建稿件',exact=True).click()

    page.locator('#platform').select_option(value='x');page.locator('#account').fill('demo_account');page.locator('#body').fill('Synthetic v0.3 never published')
    page.locator('#save').click();page.locator('article').wait_for()
    page.get_by_role('button',name='复制正文',exact=True).click()
    page.wait_for_function("() => document.querySelector('#message').textContent.includes('已复制正文')")
    assert page.evaluate('navigator.clipboard.readText()')=='Synthetic v0.3 never published'
    page.get_by_role('button',name='编辑稿件',exact=True).click();page.locator('#body').fill('Synthetic revision two')
    page.locator('#save').click();page.wait_for_function("() => document.querySelector('article pre').textContent==='Synthetic revision two'")
    t=call({'type':'list'})['state']['tasks'][0];assert t['revision']==2 and t['confirmation'] is None
    page.get_by_role('button',name='确认并开始人工交接',exact=True).focus();page.keyboard.press('Enter')
    page.get_by_role('button',name='标记提交状态未知',exact=True).wait_for()
    page.get_by_text('人工记录发布回执',exact=True).click();page.get_by_label('回执链接',exact=True).fill('https://x.com/demo_account/status/123')
    page.get_by_role('button',name='标记提交状态未知',exact=True).click()
    page.wait_for_function("() => document.querySelector('article strong').textContent.includes('结果未知')")
    assert page.get_by_label('回执链接',exact=True).input_value()=='https://x.com/demo_account/status/123'
    assert page.evaluate("document.activeElement.closest('article')?.dataset.id")==t['id']
    page.reload();page.wait_for_function("() => document.querySelector('article strong')?.textContent.includes('结果未知')")
    assert not page.get_by_role('button',name='确认并开始人工交接',exact=True).count()
    backup=page.evaluate("async () => {const {exportBackup}=await import('./core.js');return exportBackup((await chrome.runtime.sendMessage({type:'list'})).state)}")
    call({'type':'restore','backup':backup});assert call({'type':'list'})['state']['tasks'][0]['status']=='submission_unknown'
    # Reverse safety conflict: local handoff with no attempt versus incoming unknown with attempt.
    conflict=call({'type':'import','tasks':[{'platform':'weibo','account':'123','body':'合成恢复冲突'}]})['state']['tasks'][-1]
    cc={'id':conflict['id'],'revision':1,'platform':'weibo','account':'123'}
    call({'type':'confirm',**cc,'reviewed':True});call({'type':'handoff',**cc})
    incoming=page.evaluate("async()=>{const {exportBackup}=await import('./core.js');return exportBackup((await chrome.runtime.sendMessage({type:'list'})).state)}")
    remote=next(x for x in incoming['state']['tasks'] if x['id']==conflict['id']);remote['status']='submission_unknown';remote['xhs']={'attempt':{'id':'synthetic-incoming-attempt','sideEffectsPossible':True}};remote['log'].append({'event':'incoming-evidence'})
    merged=call({'type':'restore','backup':incoming})['state'];restored=next(x for x in merged['tasks'] if x['id']==conflict['id'])
    assert restored['status']=='submission_unknown' and restored['xhs']['attempt']['id']=='synthetic-incoming-attempt' and restored['restoreConflict']
    rejected=page.evaluate('(m)=>chrome.runtime.sendMessage(m)',{'type':'reconcile','id':conflict['id'],'account':'123','notPublished':True,'statement':'我已在目标账号核查，确认此稿未发布','note':'合成恢复冲突不能被未发布声明解除'})
    assert not rejected['ok']
    # An incoming draft cannot downgrade an existing unknown record.
    backup['state']['tasks'][0]['status']='draft';call({'type':'restore','backup':backup});assert call({'type':'list'})['state']['tasks'][0]['status']=='submission_unknown'
    page.set_viewport_size({'width':320,'height':700});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.get_by_role('button',name='设置',exact=True).click();assert page.locator('#settings').is_visible()
    diag=page.evaluate("async () => {const {diagnostic}=await import('./core.js');return diagnostic((await chrome.runtime.sendMessage({type:'list'})).state)}")
    assert 'demo_account' not in json.dumps(diag) and 'Synthetic' not in json.dumps(diag)
    assert not requests and not errors,(requests,errors)
    print(json.dumps({'result':'PASS','browser':worker.evaluate("navigator.userAgent.match(/Chrome\\/([0-9.]+)/)?.[1]"),'checks':['four-entry navigation','manual creation and clipboard roundtrip','edit invalidation','unknown persistence and retry refusal','versioned backup conflict safety','incoming unknown attempt quarantines local handoff and blocks reconcile','keyboard task focus and receipt input preserved','320px layout','redacted diagnostic','zero HTTPS requests','zero page errors']},ensure_ascii=False))
   finally:ctx.close()
if __name__=='__main__':run()
