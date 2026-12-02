import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs'
import {labBrowser,downloadText} from './browser-lib.mjs'
import {decodeCsv} from './csv-read.ts'

const receipt=JSON.parse(readFileSync(new URL('../verification/public-protocol-balance.json',import.meta.url),'utf8'))
const wallet=receipt.receipt.result.position.wallet
const {browser,url,close}=await labBrowser()
try {
  const page=await browser.newPage({viewport:{width:1440,height:900},timezoneId:'UTC',locale:'en-US'})
  page.setDefaultTimeout(60000)
  const errors=[]
  page.on('console',item=>{if(item.type()==='error')errors.push(item.text())})
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(url)
  const [response]=await Promise.all([
    page.waitForResponse(r=>new URL(r.url()).pathname==='/api/catalog'),
    page.getByRole('button',{name:'Read live',exact:true}).click()
  ])
  const catalog=await response.json()
  assert.equal(catalog.source,'LIVE_API',catalog.warning)
  await page.getByText('Live Coinbase API',{exact:true}).waitFor()
  await page.getByLabel('Catalogue scope').selectOption('all')
  const rows=JSON.parse(await downloadText(page,page.getByRole('button',{name:'All rows JSON'})))
  const csv=decodeCsv(await downloadText(page,page.getByRole('button',{name:'All rows CSV'})))
  assert.deepEqual(csv,rows)
  assert.equal(rows.length,catalog.stocks.length)
  assert.ok(rows.every(row=>row.dataset==='LIVE_API' && row.captured_at===catalog.capturedAt))
  await page.getByRole('button',{name:'Reconcile SNDKc',exact:true}).click()
  await page.getByLabel('Public Base address').fill(wallet)
  const [balanceResponse]=await Promise.all([
    page.waitForResponse(r=>new URL(r.url()).pathname==='/api/wallet'),
    page.getByRole('button',{name:'Read public balance',exact:true}).click()
  ])
  const result=await balanceResponse.json()
  assert.equal(result.status,'READ',JSON.stringify(result.receipt?.failures))
  await page.getByText('Live Base RPC',{exact:true}).waitFor()
  const publicProtocolBalance=await page.locator('.wallet [role="status"]').innerText()
  await page.getByRole('button',{name:'Use these raw units in scenario'}).click()
  assert.equal(await page.getByLabel('Raw balance units').inputValue(),result.position.rawBalanceUnits)
  await page.getByLabel('Raw balance units').fill('100000000')
  await page.getByRole('button',{name:'Check SNDKc policy',exact:true}).click()
  await page.locator('#policy-decision dd').filter({hasText:/^READ$/}).waitFor()
  const [guard]=JSON.parse(await downloadText(page,page.getByRole('button',{name:'Export JSON'})))
  assert.deepEqual(decodeCsv(await downloadText(page,page.getByRole('button',{name:'Export CSV'}))),[guard])
  assert.equal(guard.ticker,'SNDKc')
  assert.equal(guard.dataset,'LIVE_API')
  assert.equal(guard.oracle_status,'READ')
  assert.ok(guard.onchain_multiplier && guard.multiplier_block)
  assert.deepEqual(errors,[])
  const evidence={observedAt:new Date().toISOString(),browser:browser.version(),liveCatalogue:rows.length,
    liveRowsWithOnchainMultiplier:rows.filter(r=>r.onchain_multiplier!==null).length,fullExportEqual:true,
    guardExportEqual:true,guard,publicProtocolBalance,publicBalanceTransferredToScenario:true,consoleAndPageErrors:errors.length}
  mkdirSync('.work',{recursive:true})
  writeFileSync('.work/browser-live-next.json',JSON.stringify(evidence,null,2)+'\n')
  renameSync('.work/browser-live-next.json','verification/browser-live.json')
  console.log(JSON.stringify({contracts:rows.length,oracle:guard.oracle_status,walletStatus:result.status,consoleAndPageErrors:errors.length}))
} finally {
  await close()
}
