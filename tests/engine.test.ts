import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {describe,it,expect} from 'vitest'
import {openFrozen,sha} from '../core/source.ts'
import {findStock,parseSource,catalogOf,hasProspectus} from '../core/catalog.ts'
import {fixed,decimal,MAX_UINT} from '../core/fixed.ts'
import {valuation} from '../core/valuation.ts'
import {evaluate,defaults} from '../core/guard.ts'
import {navStatus,type Oracle} from '../core/nav.ts'
import {report,toCsv} from '../core/report.ts'
import {decodeCsv} from '../scripts/csv-read.ts'

const {catalog:c,snap}=openFrozen(),stock=findStock(c,'SNDKc'),pm=findStock(c,'PMc')
const clock={now:c.capturedAt,floor:c.capturedAt}, policy={...defaults,ticker:'SNDKc'}
const fresh={...stock,updatedAt:clock.now,nav:'100',multiplier:'1'}
const ago=(seconds:number)=>new Date(Date.parse(clock.now)-seconds*1000).toISOString()
const round={roundId:'9',answeredInRound:'9',price:'100',updatedAt:ago(0),startedAt:ago(2),block:'0x123',feed:stock.feed!}
const oracle=(patch:Partial<typeof round>={}):Oracle=>({status:'READ',round:{...round,...patch}})
describe('provenance and catalogue',()=>{
 it('rehashes each original HTTP body and joins five unique stock pages',()=>{
  expect(c.stocks).toHaveLength(435);expect(c.firstPageCount).toBe(100);expect(c.receipts).toHaveLength(8)
  expect(new Set(c.stocks.map(s=>s.contract.toLowerCase())).size).toBe(435)
  for(const h of [...Object.values(snap.sources),...snap.stockPages])expect(sha(h.body)).toBe(h.sha256)
 })
 it('rejects both a detached file digest mismatch and tampering inside a rehashed envelope',()=>{
  const tmp=mkdtempSync(join(tmpdir(),'b20-hash-test-')),name=join(tmp,'snap.json')
  try {
    const altered=structuredClone(snap);altered.sources.stocks.body+=' '
    const bytes=JSON.stringify(altered)
    writeFileSync(name,bytes);writeFileSync(name+'.sha256','0'.repeat(64))
    expect(()=>openFrozen(name)).toThrow('SNAPSHOT_FILE_HASH_MISMATCH')
    writeFileSync(name+'.sha256',sha(bytes));expect(()=>openFrozen(name)).toThrow('SNAPSHOT_SOURCE_HASH_MISMATCH')
  } finally {rmSync(tmp,{recursive:true,force:true})}
 })
 it('counts scope, NAV and positive supply independently',()=>{
  expect(c.stocks.slice(0,100).filter(s=>s.nav)).toHaveLength(10);expect(c.stocks.filter(s=>s.nav)).toHaveLength(13)
  expect(c.stocks.filter(s=>fixed(s.supply)>0n)).toHaveLength(173);expect(c.registry?.factory).toMatch(/^0x/)
 })
 it('preserves original numeric tokens past binary64 precision',()=>expect(parseSource('{"x":1.123456789012345678,"tiny":1e-8}')).toEqual({x:'1.123456789012345678',tiny:'1e-8'}))
 it('rejects partial pagination and duplicate contracts',()=>{
  expect(()=>catalogOf({...snap,stockPages:[]},'LIVE_API',null)).toThrow('INCOMPLETE_CATALOG')
  expect(()=>catalogOf({...snap,stockPages:[snap.sources.stocks,...snap.stockPages]},'LIVE_API',null)).toThrow('DUPLICATE_CONTRACT')
 })
 it('uses address identity, rejects ticker ambiguity, and corroborates the primary filing',()=>{
  expect(findStock(c,stock.contract.toLowerCase())).toBe(stock);expect(hasProspectus(stock)).toBe(true)
  expect(()=>findStock({...c,stocks:[stock,stock]},'sndkc')).toThrow('AMBIGUOUS');expect(()=>findStock(c,'NOPE')).toThrow('UNKNOWN_STOCK')
 })
})
describe('integer valuation and units',()=>{
 it.each([[stock,'8','87.50','800'],[pm,'1.5588212','35.85','155.8821201905387']] as const)('reconciles a one-token share-price scenario for $ticker',(s,shares,pct,usd)=>{
  const v=valuation(s,'100000000','SIMULATED_SHARE_PRICE','100')
  expect(v.share_equivalent_ui).toBe(shares);expect(v.mispricing_pct).toBe(pct);expect(v.true_b20_usd).toBe(usd)
 })
 it('uses official token NAV exactly once for an 8x token',()=>{
  const v=valuation(stock,'100000000');expect(v.true_b20_usd).toBe(stock.nav);expect(v.naive_erc20_usd).toBe(stock.nav);expect(v.mispricing_delta_usd).toBe('0');expect(v.mispricing_pct).toBe('0.00')
 })
 it('preserves unknown dollar fields with missing PMc NAV',()=>{const v=valuation(pm,'100000000');expect([v.true_b20_usd,v.naive_erc20_usd,v.mispricing_bps,v.mispricing_delta_usd]).toEqual([null,null,null,null]);expect(v.unit_mismatch_pct).toBe('35.85')})
 it.each(['0','-1','0.0000000000000000001','NaN'])('fails closed on invalid multiplier %s',multiplier=>{
  expect(()=>valuation({...stock,multiplier},'1')).toThrow()
  expect(evaluate(c,{...stock,multiplier},policy,clock)).toMatchObject({decision:'BLOCK',safeShareEquivalent:null})
 })
 it('handles the largest uint256 holding and rejects overflow input',()=>{
  expect(valuation(stock,MAX_UINT.toString()).share_equivalent_ui).toBe(decimal(MAX_UINT*8n,8))
  expect(()=>valuation(stock,(MAX_UINT+1n).toString())).toThrow('RAW_BALANCE')
 })
 it.each(['-1','1.2','1e8',' 1',''])('rejects invalid unit string %s',v=>expect(()=>valuation(stock,v)).toThrow('RAW_BALANCE'))
 it('preserves reverse split signs, fractional UI floors and zero exposure',()=>{
  const v=valuation({...stock,multiplier: '0.5'},'1','SIMULATED_SHARE_PRICE','100')
  expect(v.share_equivalent_ui).toBe('0');expect(v.mispricing_pct).toBe('-100.00');expect(valuation(stock,'0').mispricing_bps).toBeNull()
 })
 it('uses exact decimal scientific notation and rejects excess precision',()=>{expect(fixed('1e-8',8)).toBe(1n);expect(()=>fixed('2e-19')).toThrow('EXCESS_PRECISION')})
})
describe('NAV and guard boundaries',()=>{
 it('allows a complete fresh historical policy at the frozen clock',()=>expect(evaluate(c,fresh,policy,clock)).toMatchObject({decision:'ALLOW',decisionContext:'HISTORICAL_POLICY_REPLAY'}))
 it('keeps the age limit inclusive and blocks one second later',()=>{expect(navStatus({...fresh,updatedAt:ago(3600)},clock,60).state).toBe('FRESH');expect(evaluate(c,{...fresh,updatedAt:ago(3601)},policy,clock).decision).toBe('BLOCK')})
 it.each([['2026-12-05T16:00:00Z','2026-12-04T20:00:00Z','STALE_AFTER_HOURS'],['2026-12-01T16:00:00Z','2026-12-01T14:00:00Z','STALE_CRITICAL'],['2026-12-06T16:00:00Z','2026-12-01T14:00:00Z','STALE_CRITICAL']])('classifies the UTC clock at %s',(now,updatedAt,state)=>expect(navStatus({...fresh,updatedAt},{now},60).state).toBe(state))
 it('blocks missing NAV, invalid price, future API date and clock rollback',()=>{
  expect(navStatus(pm,clock,60).state).toBe('MISSING_API_NAV')
  for(const nav of ['0','-1','bad'])expect(evaluate(c,{...fresh,nav},policy,clock).reasons).toContain('INVALID_API_PRICE')
  expect(navStatus({...fresh,updatedAt:ago(-1)},clock,60).reasons).toContain('FUTURE_API_TIMESTAMP')
  expect(evaluate(c,fresh,policy,{now:ago(1),floor:clock.now}).reasons).toContain('CLOCK_ROLLBACK_OR_INVALID')
 })
 it.each([['0','INVALID_CHAINLINK_PRICE'],['-7','INVALID_CHAINLINK_PRICE']])('blocks a Chainlink price of %s',(price,code)=>expect(evaluate(c,fresh,policy,clock,oracle({price})).blockReasons).toContain(code))
 it('blocks stale, future, incomplete, wrong-feed and unavailable Chainlink reads',()=>{
  for(const [patch,code] of [[{updatedAt:ago(6000),startedAt:ago(6100)},'STALE_CHAINLINK'],[{updatedAt:ago(-4)},'FUTURE_CHAINLINK_TIMESTAMP'],[{answeredInRound:'7'},'INCOMPLETE_CHAINLINK_ROUND'],[{feed:'0x00'},'CHAINLINK_FEED_MISMATCH']] as const)
    expect(evaluate(c,fresh,policy,clock,oracle(patch)).blockReasons).toContain(code)
  expect(evaluate(c,fresh,policy,clock,{status:'UNAVAILABLE',reason:'RPC_TIMEOUT'}).decision).toBe('BLOCK')
 })
 it('compares same-basis prices at and one unit over the divergence limit',()=>{
  expect(navStatus(fresh,clock,60,oracle({price:'101'})).state).toBe('FRESH')
  expect(navStatus(fresh,clock,60,oracle({price:'101.000000000000000001'})).state).toBe('CHAINLINK_DIVERGENCE')
 })
 it('checks a pause override and the document, ISIN, registry and issuance evidence',()=>{
  expect(evaluate(c,{...fresh,paused:['transfers']},policy,clock).blockReasons).toContain('PAUSED_FEATURES')
  expect(evaluate(c,{...fresh,paused:['transfers']},{...policy,allowPaused:true},clock)).toMatchObject({decision:'WARN',warnings:['PAUSE_OVERRIDE']})
  const g=evaluate({...c,registry:null},{...fresh,adgmIsin:null,documents:[],supply:'0',firstMint:null},policy,clock)
  expect(evaluate(c,{...fresh,adgmIsin:'AE000A4AWGU6'},policy,clock).reasons).toContain('ADGM_ISIN_MISSING_OR_INVALID')
  expect(g.blockReasons).toEqual(expect.arrayContaining(['PRIMARY_PROSPECTUS_MISSING','ADGM_ISIN_MISSING_OR_INVALID','BASE_REGISTRY_UNVERIFIED','NO_POSITIVE_SUPPLY','FIRST_MINT_UNCONFIRMED']))
 })
 it('keeps risk limits exact before formatting and prevents live fallback ALLOW',()=>{
  expect(evaluate(c,{...fresh,nav:'100.000000000000000001'},{...policy,maxPositionUsd:'100'},clock).blockReasons).toContain('POSITION_CAP_EXCEEDED')
  expect(evaluate(c,{...fresh,multiplier:'1.010000000000000001'},policy,clock).blockReasons).toContain('MULTIPLIER_DRIFT_LIMIT')
  expect(evaluate({...c,source:'FROZEN_FALLBACK'},fresh,policy,clock).blockReasons).toContain('LIVE_DATA_UNAVAILABLE')
  expect(evaluate({...c,source:'LIVE_API'},fresh,policy,clock).blockReasons).toContain('CHAINLINK_READ_REQUIRED')
 })
 it('uses exact onchain WAD at a policy boundary and tolerates documented REST-scale precision',()=>{
  const published={...fresh,multiplier:'1.01'}, live={...c,source:'LIVE_API' as const}
  const o:Oracle={...oracle(),tokenMultiplier:{value:'1.010000000000000001',block:'0x123'}}
  const g=evaluate(live,published,policy,clock,o)
  expect(g.multiplierEvidence.comparison).toBe('WITHIN_API_NUMERIC_PRECISION');expect(g.blockReasons).toContain('MULTIPLIER_DRIFT_LIMIT')
  expect(evaluate(live,published,policy,clock,{...o,tokenMultiplier:{value:'2',block:'0x123'}}).blockReasons).toContain('API_ONCHAIN_MULTIPLIER_MISMATCH')
 })
 it('maps invalid policy to an error and exposes unmapped-feed warning',()=>{
  expect(()=>evaluate(c,fresh,{...policy,maxPositionUsd:'-1'},clock)).toThrow('INVALID_POSITION_CAP')
  expect(()=>navStatus(fresh,clock,-1)).toThrow('INVALID_NAV_POLICY')
  expect(evaluate(c,{...fresh,feed:null},policy,clock).decision).toBe('WARN')
 })
})
describe('nullable CSV reconciliation',()=>{
 it('round trips every field of all 435 rows, including unknown and empty',()=>{
  const a=report(c,clock);expect(a).toHaveLength(435);expect(decodeCsv(toCsv(a))).toEqual(a)
 })
 it('round trips embedded comma, quote and newline in an evidence field',()=>{
  const row={...report(c,clock)[0],reasons:'a,"b"\r\nnext'};expect(decodeCsv(toCsv([row]))).toEqual([row])
 })
})
