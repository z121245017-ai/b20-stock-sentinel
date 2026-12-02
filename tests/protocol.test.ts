import {describe,it,expect,beforeAll,afterAll} from 'vitest'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import {defaults} from '../core/guard.ts'
import {decodeCsv} from '../scripts/csv-read.ts'
import {openFrozen} from '../core/source.ts'
const {catalog}=openFrozen(), publicAccount=catalog.registry!.factory
describe('MCP stdio subprocess',()=>{
 const client=new Client({name:'independent-acceptance-client',version:'1.0.0'})
 const transport=new StdioClientTransport({command:process.execPath,args:[resolve('mcp/index.ts'),'--snapshot'],stderr:'pipe'})
 beforeAll(async()=>{await client.connect(transport)})
 afterAll(async()=>{await client.close()})
 const call=async(name:string,args:Record<string,unknown>)=>{
  const r=await client.callTool({name,arguments:args});expect(r.isError).not.toBe(true)
  expect(JSON.parse((r.content as {text:string}[])[0].text)).toEqual(r.structuredContent)
  return r.structuredContent!
 }
 it('initializes, negotiates tools and lists six read-only schemas',async()=>{
  expect(client.getServerVersion()?.name).toBe('b20-stock-sentinel');const r=await client.listTools()
  expect(r.tools).toHaveLength(6);expect(r.tools.every(t=>t.annotations?.readOnlyHint&&t.inputSchema.type==='object')).toBe(true)
 })
 it('round trips every tool, structured results and tool-call error recovery',async()=>{
  expect(await call('b20_list_stocks',{scope:'all',offset:430,limit:10})).toMatchObject({count:435,nextOffset:null})
  expect(await call('b20_audit_multiplier_drift',{ticker:'SNDKc',basis:'SIMULATED_SHARE_PRICE',sharePriceUsd:'100'})).toMatchObject({mispricing_pct:'87.50'})
  expect(await call('b20_check_nav_freshness',{ticker:'PMc'})).toMatchObject({state:'MISSING_API_NAV'})
  expect(await call('b20_evaluate_agent_guard',{ticker:'SNDKc',...defaults})).toMatchObject({decision:'BLOCK',safeShareEquivalent:'8'})
  expect(await call('b20_inspect_wallet_exposure',{ticker:'SNDKc',wallet:publicAccount})).toMatchObject({status:'UNKNOWN',position:null})
  const bad=await client.callTool({name:'b20_evaluate_agent_guard',arguments:{ticker:'SNDKc',rawBalanceUnits:100}});expect(bad.isError).toBe(true)
  expect(await call('b20_probe_network',{})).toMatchObject({status:'NOT_READ'})
 })
})
describe('CLI subprocess',()=>{
 const run=(...args:string[])=>execFileSync(process.execPath,['cli/index.ts',...args],{encoding:'utf8',maxBuffer:5*1024*1024,stdio:['ignore','pipe','pipe']})
 it('exports every field of all rows identically to JSON and nullable CSV',()=>{
  const json=JSON.parse(run('export','--format','json')),csv=run('export','--format','csv')
  expect(json).toHaveLength(435);expect(decodeCsv(csv)).toEqual(json)
  const pair=JSON.parse(run('export','--format','both'));expect(decodeCsv(pair.csv)).toEqual(pair.rows)
 })
 it('runs snapshot, audit and guard without prompts and rejects invalid policy',()=>{
  expect(JSON.parse(run('snapshot')).sources.stocks.sha256).toBe(catalog.receipts[0].sha256)
  expect(JSON.parse(run('audit','--ticker','PMc','--share-price','100')).mispricing_pct).toBe('35.85')
  expect(JSON.parse(run('guard','--ticker','SNDKc')).reasons).toContain('MULTIPLIER_DRIFT_LIMIT')
  expect(()=>run('guard','--policy','{"maxNavAgeMinutes":-1}')).toThrow()
 })
})
