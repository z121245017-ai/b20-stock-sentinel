import type {Catalog} from './catalog.ts'
import type {Clock,Oracle} from './nav.ts'
import {defaults,type Policy} from './guard.ts'
import {reportRow} from './report.ts'
import {reader,readOracle,type Network} from './rpc.ts'

/** Unpriced rows are blocked even without an RPC read. Cross-check every priced or mapped row. */
export async function catalogueReport(c:Catalog,clockFor:(c:Catalog)=>Clock,params:Omit<Policy,'ticker'>=defaults,network:Network='base') {
  const evidence=new Map<string,Oracle>()
  if(c.source==='LIVE_API'){
    const relevant=c.stocks.filter(s=>s.feed||s.nav),rpc=reader(network)
    for(let i=0;i<relevant.length;i+=3)await Promise.all(relevant.slice(i,i+3).map(async s=>{
      evidence.set(s.contract,readOracle(await rpc.inspect(s)))
    }))
  }
  const clock=clockFor(c)
  return c.stocks.map(s=>reportRow(c,s,params,clock,evidence.get(s.contract)))
}
