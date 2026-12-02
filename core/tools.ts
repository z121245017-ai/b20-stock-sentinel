import { addressPattern, findStock, hasProspectus, type Catalog } from './catalog.ts'
import { defaults, evaluate, type Policy } from './guard.ts'
import { navStatus, type Clock, type Oracle } from './nav.ts'
import { valuation, type Basis } from './valuation.ts'
import { reader, readOracle, type Network } from './rpc.ts'
import { fixed, compareMultiplier } from './fixed.ts'
export type Ctx = {current:()=>Promise<Catalog>;clock:(c:Catalog)=>Clock}
export function service(ctx:Ctx, network:Network='base') {
  const rpc=reader(network)
  async function evidence(c:Catalog,s:ReturnType<typeof findStock>):Promise<Oracle> {
    if (c.source==='LIVE_API') return readOracle(await rpc.inspect(s))
    return {status:s.feed?'NOT_READ':'UNMAPPED'}
  }
  return {
    async list(scope:'first100'|'all'='first100', offset=0, limit=100) {
      const c=await ctx.current(), a= scope==='all' ? c.stocks : c.stocks.filter(s=>s.page===1)
      return {source:c.source, capturedAt:c.capturedAt, snapshotSha256:c.snapshotSha256, warning:c.warning??null,
        scope,count:a.length,catalogCount:c.stocks.length, offset,nextOffset:offset+limit<a.length?offset+limit:null,
        navCovered:a.filter(s=>s.nav!==null).length,prospectusCovered:a.filter(hasProspectus).length,positiveSupply:a.filter(s=>fixed(s.supply)>0n).length,
        stocks:a.slice(offset,offset+limit).map(({documents,...s})=>({...s,primaryProspectus:documents.find(d=>d.type==='primary')?.url??null}))}
    },
    async audit(ticker:string,rawBalanceUnits=defaults.rawBalanceUnits,basis:Basis='TOKEN_NAV',sharePriceUsd?:string) {
      const c=await ctx.current(),s=findStock(c,ticker)
      return {source:c.source, capturedAt:c.capturedAt, warning:c.warning??null, scenario:basis==='TOKEN_NAV'?'REFERENCE_VALUE':'LOCAL_SIMULATION', ...valuation(s,rawBalanceUnits,basis,sharePriceUsd)}
    },
    async nav(ticker:string,maxNavAgeMinutes=60,maxDivergenceBps=100) {
      const c=await ctx.current(),s=findStock(c,ticker),oracle=await evidence(c,s)
      return {ticker:s.ticker,source:c.source,capturedAt:c.capturedAt,warning:c.warning??null,...navStatus(s,ctx.clock(c),maxNavAgeMinutes,oracle,maxDivergenceBps)}
    },
    async guard(p:Policy) {
      const c=await ctx.current(),s=findStock(c,p.ticker),oracle=await evidence(c,s)
      return evaluate(c,s,p,ctx.clock(c),oracle)
    },
    async wallet(ticker:string,wallet:string) {
      if (!addressPattern.test(wallet)) throw Error('INVALID_PUBLIC_ADDRESS')
      const c=await ctx.current(),s=findStock(c,ticker)
      if (c.source!=='LIVE_API') return {status:'UNKNOWN',source:c.source,reason:c.source==='FROZEN_API'?'WALLET_NOT_IN_SNAPSHOT':'LIVE_DATA_UNAVAILABLE',wallet,ticker:s.ticker,position:null}
      const receipt=await rpc.inspect(s,wallet)
      if (receipt.status!=='READ') return {status:'UNKNOWN',source:'LIVE_RPC',receipt,position:null}
      const position=receipt.result.position!
      const clock=ctx.clock(c), nav=navStatus(s,clock,defaults.maxNavAgeMinutes,receipt.result.oracle)
      const multiplierComparison=compareMultiplier(fixed(s.multiplier),fixed(position.onchainMultiplier))
      const verified=position.balancesAgree && multiplierComparison!=='MATERIAL_DIFFERENCE'
      return {status:verified?'READ':'MISMATCH',source:'LIVE_RPC',catalogSource:c.source,capturedAt:c.capturedAt,ticker:s.ticker,receipt,position,nav,multiplierComparison,
        referenceValue:verified?valuation({...s,multiplier:position.onchainMultiplier},position.rawBalanceUnits):null}
    },
    async network() { const c=await ctx.current(); return c.source==='LIVE_API'?rpc.probe():{status:'NOT_READ',source:c.source,network} }
  }
}
