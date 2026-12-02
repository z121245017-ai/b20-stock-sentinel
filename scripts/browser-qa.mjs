import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
import {labBrowser,root,downloadText,sleep} from './browser-lib.mjs'
import {decodeCsv} from './csv-read.ts'
import {openFrozen} from '../core/source.ts'
const {browser,url,close}=await labBrowser(),{catalog}=openFrozen()
const verification=process.env.B20_QA_OUT??'verification'
mkdirSync(verification,{recursive:true})
const receipt={observedAt:new Date().toISOString(),browser:'Headless Chromium '+browser.version(),source:'production dist served on loopback',viewports:[],additional:{},passed:false}
const overflow=page=>page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth)
const errors=page=>{const consoleErrors=[],pageErrors=[];page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text())});page.on('pageerror',e=>pageErrors.push(e.message));return {consoleErrors,pageErrors}}
const nav=(p,name)=>p.getByRole('navigation').getByRole('button',{name,exact:true}).click()
const chosen = page => page.getByRole('region',{name:'Selected instrument',exact:true})
const reconcileButton = (page,ticker) => page.getByRole('button',{name:'Reconcile '+ticker,exact:true})
const clickPreset = (page,ticker) => page.getByRole('button',{name:ticker,exact:true}).click()
const instrument = (page,ticker) => page.getByLabel('Instrument',{exact:true}).selectOption(catalog.stocks.find(s=>s.ticker===ticker).contract)
const guardCall = async page => JSON.parse(await page.getByTestId('tool-call').innerText())
const decision = page => page.locator('.verdict-word').innerText()
const usdCap = page => page.getByLabel('Max position (USD)',{exact:true})

async function firstScreen(locator,height) {
  const box=await locator.evaluate(node=>{
    const rect=node.getBoundingClientRect()
    return {top:Math.round(rect.top+scrollY),bottom:Math.ceil(rect.bottom+scrollY)}
  })
  assert.ok(box.top>=0 && box.bottom<=height,JSON.stringify({firstScreen:box,height}))
  return box
}

async function checkMatrix(page,count) {
  const cells=page.locator('.matrix button')
  const active=page.locator('.matrix button[tabindex="0"]')
  assert.equal(await cells.count(),count)
  assert.equal(await active.count(),1)
  const columns=await page.locator('.matrix').evaluate(grid=>getComputedStyle(grid).gridTemplateColumns.split(/\s+/).length)
  await active.focus()
  for(const [key,index] of [['Home',0],['ArrowRight',1],['ArrowDown',1+columns],['ArrowUp',1],['ArrowLeft',0],['End',count-1]]){
    await page.keyboard.press(key)
    assert.equal(await active.count(),1)
    assert.equal(await active.getAttribute('data-index'),String(index))
    assert.equal(await active.evaluate(node=>node===document.activeElement),true)
    assert.equal(await chosen(page).locator('h2').innerText(),(await active.getAttribute('aria-label')).slice('Inspect '.length))
  }
  await page.keyboard.press('Tab')
  assert.equal(await page.evaluate(()=>Boolean(document.activeElement.closest('.matrix'))),false)
  await active.focus();await page.keyboard.press('Home')
  return {count,tabStops:1,columns,arrowAndBoundaryKeys:true,oneTabExits:true}
}

async function checkPolicyRoundTrip(page) {
  await instrument(page,'CRCLc')
  const drift=page.getByLabel('Max multiplier drift (bps)')
  const age=page.getByLabel('Max NAV age (minutes)')
  const docs=page.getByLabel('Require verified prospectus and ADGM ISIN')
  const paused=page.getByLabel('Allow reported pauses with warning')
  const raw=page.getByLabel('Raw balance units')
  const restore=page.getByRole('button',{name:'Restore default limits and checks'})
  await restore.click();assert.equal(await decision(page),'ALLOW')
  await usdCap(page).fill('10');await drift.fill('125');await age.fill('90')
  await docs.uncheck();await paused.check()
  const call=await guardCall(page)
  assert.deepEqual(call.params.arguments,{ticker:'CRCLc',rawBalanceUnits:'100000000',maxMultiplierDriftBps:125,
    maxNavAgeMinutes:90,maxPositionUsd:'10',requireProspectus:false,allowPaused:true})
  assert.equal(await decision(page),'BLOCK')
  const before=JSON.parse(await downloadText(page,page.getByRole('button',{name:'Export JSON'})))
  assert.equal(before[0].true_b20_usd,'48.92999464')
  assert.equal(before[0].reasons,'POSITION_CAP_EXCEEDED')
  await nav(page,'Reconciliation')
  await page.getByLabel('Price basis').selectOption('SIMULATED_SHARE_PRICE')
  await page.getByLabel('Simulated USD per share').fill('125.25')
  await page.getByRole('button',{name:'Check CRCLc policy',exact:true}).click()
  assert.equal(await decision(page),'BLOCK')
  assert.deepEqual(await guardCall(page),call)
  const returned=decodeCsv(await downloadText(page,page.getByRole('button',{name:'Export CSV'})))
  assert.deepEqual(returned,before)
  await raw.fill('123456789');await usdCap(page).fill('')
  assert.equal(await page.getByRole('alert').count(),1)
  await nav(page,'Risk radar');await nav(page,'Reconciliation')
  assert.equal(await page.getByLabel('Simulated USD per share').inputValue(),'125.25')
  assert.equal(await page.getByLabel('Raw balance units').inputValue(),'123456789')
  await page.getByLabel('Price basis').selectOption('TOKEN_NAV')
  await page.getByRole('button',{name:'Check CRCLc policy',exact:true}).click()
  assert.equal(await raw.inputValue(),'123456789')
  assert.equal(await usdCap(page).inputValue(),'')
  assert.equal(await page.getByRole('alert').count(),1)
  assert.equal(await page.getByTestId('tool-call').count(),0)
  assert.equal(await page.getByRole('button',{name:/Export (JSON|CSV)/}).count(),0)
  await restore.click()
  assert.deepEqual((await guardCall(page)).params.arguments,{ticker:'CRCLc',rawBalanceUnits:'123456789',maxMultiplierDriftBps:100,
    maxNavAgeMinutes:60,maxPositionUsd:'10000',requireProspectus:true,allowPaused:false})
  await raw.fill('100000000')
  await clickPreset(page,'SNDKc');assert.equal(await decision(page),'BLOCK')
  await drift.fill('70000');assert.equal(await decision(page),'ALLOW')
  await nav(page,'Reconciliation');assert.equal(await page.getByLabel('Price basis').inputValue(),'TOKEN_NAV')
  await page.getByRole('button',{name:'Check SNDKc policy',exact:true}).click()
  assert.equal(await decision(page),'ALLOW')
  return {ticker:before[0].ticker,rawUnits:before[0].raw_balance_units,referenceUsd:before[0].true_b20_usd,
    capUsd:before[0].max_position_usd,before:before[0].decision,after:returned[0].decision,reason:before[0].reasons,
    callAndExportUnchanged:true,invalidDraftRetained:true,explicitResetVerified:true,relaxedSndkcVerdict:'ALLOW'}
}

try{
  for(const [width,height] of [[1440,900],[768,900],[390,844],[320,740]]){
    const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,locale:'en-US',timezoneId:'UTC'})
    const page=await context.newPage(),err=errors(page),states=[]
    const measure=async name=>states.push({name,overflow:await overflow(page)})
    await page.goto(url);await page.getByRole('heading',{name:'Risk radar',exact:true}).waitFor();await page.evaluate(()=>document.fonts.ready)
    assert.equal(await page.getByRole('button',{name:/^Inspect /}).count(),100)
    const focus=chosen(page)
    assert.equal(await focus.locator('h2').innerText(),'SNDKc')
    assert.match(await focus.locator('.unit-equation').innerText(),/1 token\s*=\s*8 shares/)
    assert.deepEqual(await focus.locator('.case-prices > div strong').allInnerTexts(),['$100.00','$800.00'])
    assert.match(await focus.locator('.case-gap').innerText(),/87\.50% below/)
    const visible={defaultAction:await firstScreen(reconcileButton(page,'SNDKc'),height)}
    const screenshot='radar-'+width+'x'+height+'.png'
    await page.screenshot({path:join(verification,screenshot)});await measure('radar first page')
    const keyboard=[await checkMatrix(page,100)]
    await page.getByLabel('Catalogue scope').selectOption('all')
    assert.equal(await page.getByRole('button',{name:/^Inspect /}).count(),435);await measure('radar full catalogue')
    visible.allAction=await firstScreen(reconcileButton(page,'SNDKc'),height)
    keyboard.push(await checkMatrix(page,435))
    const search=page.getByLabel('Search instruments'),filter=page.getByLabel('Filter instruments')
    await search.fill('PMc')
    assert.equal(await page.getByRole('button',{name:'Inspect PMc',exact:true}).count(),1)
    assert.equal(await focus.locator('h2').innerText(),'PMc')
    await filter.selectOption('fresh')
    assert.equal(await focus.locator('h2').innerText(),'No instrument selected')
    assert.equal(await focus.getByRole('button',{name:/Reconcile /}).count(),0)
    await filter.selectOption('all');await search.fill('no-such-contract')
    assert.equal(await page.locator('.matrix button').count(),0)
    assert.equal(await page.getByRole('button',{name:/^Reconcile /}).count(),0)
    await page.getByRole('button',{name:'Clear filters'}).click()
    assert.equal(await page.locator('.matrix button').count(),435)
    await search.fill('PMc');await reconcileButton(page,'PMc').click()
    assert.equal(await page.locator('#reconciled-value h2').innerText(),'PMc reconciliation')
    await nav(page,'Risk radar')
    assert.equal(await search.inputValue(),'PMc')
    assert.equal(await focus.locator('h2').innerText(),'PMc')
    await reconcileButton(page,'PMc').click()
    assert.match(await page.locator('.bigval').innerText(),/35\.85%/);await measure('share reconciliation')
    await page.getByRole('button',{name:'SNDKc',exact:true}).click()
    assert.match(await page.locator('.bigval').innerText(),/87\.50%/)
    visible.reconciliation=await firstScreen(page.locator('.bigval'),height)
    const policyArrowGap=await page.locator('.policy-link').evaluate(button=>{
      const [label,arrow]=button.children
      return arrow.getBoundingClientRect().left-label.getBoundingClientRect().right
    })
    assert.ok(policyArrowGap>=8,'Policy button label and arrow require a visible gap')
    await page.getByLabel('Price basis').selectOption('TOKEN_NAV');assert.match(await page.locator('.bigval').innerText(),/0\.00%/)
    await page.getByRole('button',{name:'PMc',exact:true}).click();assert.match(await page.locator('.comparison').innerText(),/Unknown/)
    await page.getByRole('button',{name:'ANTc',exact:true}).click();await page.getByRole('button',{name:'SPCXc',exact:true}).click();await page.getByRole('button',{name:'NVDAc',exact:true}).click()
    await nav(page,'Policy lab');await page.getByRole('button',{name:'SNDKc',exact:true}).click()
    assert.equal(await page.locator('.verdict-word').innerText(),'BLOCK')
    visible.verdict=await firstScreen(page.locator('.verdict-word'),height)
    await page.getByLabel('Max multiplier drift (bps)').fill('70000');assert.equal(await page.locator('.verdict-word').innerText(),'ALLOW')
    await page.getByLabel('Max position (USD)').fill('100');assert.equal(await page.locator('.verdict-word').innerText(),'BLOCK');await measure('policy verdict')
    const j=JSON.parse(await downloadText(page,page.getByRole('button',{name:'Export JSON'}))),csv=await downloadText(page,page.getByRole('button',{name:'Export CSV'}))
    assert.deepEqual(decodeCsv(csv),j);assert.match(j[0].reasons,/POSITION_CAP_EXCEEDED/)
    assert.equal(JSON.parse(await page.getByTestId('tool-call').innerText()).params.arguments.maxPositionUsd,'100')
    const policyPersistence=await checkPolicyRoundTrip(page)
    await page.getByText('Full decision JSON',{exact:true}).click();await measure('expanded decision')
    await page.getByRole('button',{name:'Sources',exact:true}).click();await page.getByText('Source URLs, UTC timestamps and content hashes',{exact:true}).click();await measure('expanded provenance')
    await nav(page,'Risk radar')
    assert.equal(await search.inputValue(),'');assert.equal(await focus.locator('h2').innerText(),'SNDKc')
    if(width===1440){
      const all=JSON.parse(await downloadText(page,page.getByRole('button',{name:'All rows JSON'})))
      assert.deepEqual(decodeCsv(await downloadText(page,page.getByRole('button',{name:'All rows CSV'}))),all)
      assert.equal(all.length,435);receipt.additional.fullExport={rows:all.length,fieldsPerRow:Object.keys(all[0]).length,identical:true}
    }
    await context.setOffline(true);await page.getByRole('button',{name:'Read live',exact:true}).click()
    await page.getByText('Fallback · frozen snapshot',{exact:true}).waitFor();await nav(page,'Policy lab')
    assert.match(await page.locator('.reason-list').innerText(),/LIVE_DATA_UNAVAILABLE/);await measure('offline fallback')
    const row={width,height,screenshot,firstScreen:visible,policyArrowGapCssPx:policyArrowGap,keyboard,searchSelectionAndEmptyState:true,policyPersistence,checkedStates:states,console_errors:err.consoleErrors.length,page_errors:err.pageErrors.length,horizontal_overflow_px:Math.max(...states.map(s=>s.overflow)),guard_export_equal:true}
    receipt.viewports.push(row);assert.deepEqual(err,{consoleErrors:[],pageErrors:[]});assert.equal(row.horizontal_overflow_px,0)
    await context.close()
  }
  const direct=await browser.newContext({viewport:{width:390,height:844}}),file=await direct.newPage(),fileErrors=errors(file),external=[]
  file.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url())})
  await file.goto(pathToFileURL(join(root,'dist/offline.html')).href);await file.getByRole('heading',{name:'Risk radar'}).waitFor()
  const setup=file.getByRole('region',{name:'Local server setup'}),toggle=file.getByRole('button',{name:'Live setup'})
  await toggle.click()
  assert.equal(await setup.locator('pre').innerText(),'node scripts/install-offline.mjs\nnpm run preview')
  assert.equal(await file.getByTestId('source-mode').innerText(),'Frozen API snapshot')
  await toggle.click()
  await reconcileButton(file,'SNDKc').click()
  await file.getByRole('button',{name:'Show local server setup'}).click()
  await file.locator('#live-setup:focus').waitFor({timeout:3000})
  assert.equal(await file.getByLabel('Public Base address').count(),0)
  await direct.setOffline(true);await file.reload()
  await nav(file,'Reconciliation');assert.match(await file.locator('.bigval').innerText(),/87\.50%/)
  await file.getByRole('button',{name:'Check SNDKc policy',exact:true}).click()
  assert.equal((await guardCall(file)).params.arguments.ticker,'SNDKc')
  const fileJson=JSON.parse(await downloadText(file,file.getByRole('button',{name:'Export JSON'})))
  assert.deepEqual(decodeCsv(await downloadText(file,file.getByRole('button',{name:'Export CSV'}))),fileJson)
  assert.equal(fileJson[0].dataset,'FROZEN_API')
  assert.deepEqual(external,[]);assert.deepEqual(fileErrors,{consoleErrors:[],pageErrors:[]})
  receipt.additional.offlineDoubleClick={onlineAndOfflineFileMode:true,setupCommandsVerified:true,walletSetupVerified:true,guardExportsEqual:true,externalRequests:0,errors:0,sndkcScenario:'87.50%'}
  await direct.close()
  const fault=await browser.newContext(),page=await fault.newPage(),er=errors(page)
  await page.goto(url);await page.getByRole('heading',{name:'Risk radar'}).waitFor()
  // Keep the read pending past the real client deadline while the frozen catalogue remains usable.
  let pending;await page.route('**/api/catalog',r=>{pending=r})
  const start=Date.now();await page.getByRole('button',{name:'Read live',exact:true}).click()
  await nav(page,'Reconciliation');assert.match(await page.locator('.bigval').innerText(),/87\.50%/)
  await page.getByText('Fallback · frozen snapshot',{exact:true}).waitFor({timeout:18000})
  receipt.additional.weakNetwork={fallbackMs:Date.now()-start,snapshotInteractiveWhileLoading:true}
  if(pending)await pending.fulfill({status:200,contentType:'application/json',body:'{}'}).catch(()=>{})
  await page.unrouteAll();await page.getByRole('button',{name:'Use snapshot',exact:true}).click()
  await page.route('**/api/wallet?*',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:'UNKNOWN',receipt:{failures:['RPC_HTTP_403','RPC_TIMEOUT']},position:null})}))
  await page.getByLabel('Public Base address').fill(catalog.registry.factory);await page.getByRole('button',{name:'Read public balance'}).click()
  await page.getByText('Balance unknown',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:/Use these raw units/}).count(),0)
  receipt.additional.rpcFailure={injected:true,position:'unknown'};await sleep(100);assert.deepEqual(er,{consoleErrors:[],pageErrors:[]});await fault.close()
  receipt.passed=true
}finally{
  writeFileSync(join(verification,'qa_20261202.json'),JSON.stringify(receipt,null,2)+'\n');await close()
}
console.log(JSON.stringify({viewports:receipt.viewports.map(({width,height,console_errors,page_errors,horizontal_overflow_px})=>({width,height,console_errors,page_errors,horizontal_overflow_px})),additional:receipt.additional}))
