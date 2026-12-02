import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {writeFileSync} from 'node:fs'
import {once} from 'node:events'
import {defaults} from '../core/guard.ts'
const proc=spawn(process.execPath,['mcp/index.ts','--snapshot'],{stdio:['pipe','pipe','pipe']})
const lines=createInterface({input:proc.stdout})[Symbol.asyncIterator](),frames=[]
let next=0
async function exchange(method,params) {
  const request={jsonrpc:'2.0',id:++next,method,params}
  proc.stdin.write(JSON.stringify(request)+'\n')
  const {value,done}=await lines.next();if(done)throw Error('Early EOF')
  const response=JSON.parse(value)
  if(response.id!==next||response.jsonrpc!=='2.0'||response.error||response.result?.isError)throw Error('Unexpected JSON-RPC response')
  frames.push({request,response})
}
const deadline=setTimeout(()=>proc.kill(),20000)
try{
 await exchange('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'b20-wire-acceptance',version:'1.0'}})
 const notification={jsonrpc:'2.0',method:'notifications/initialized'};proc.stdin.write(JSON.stringify(notification)+'\n');frames.push({notification})
 await exchange('tools/list',{})
 for(const [name,args] of [['b20_list_stocks',{limit:1}],['b20_audit_multiplier_drift',{ticker:'PMc',basis:'SIMULATED_SHARE_PRICE',sharePriceUsd:'100'}],
   ['b20_check_nav_freshness',{ticker:'SNDKc'}],['b20_evaluate_agent_guard',{ticker:'SNDKc',...defaults}],
   ['b20_inspect_wallet_exposure',{ticker:'SNDKc',wallet:'0x498581ff718922c3f8e6a244956af099b2652b2b'}],['b20_probe_network',{}]]){
   await exchange('tools/call',{name,arguments:args})
 }
 writeFileSync('verification/mcp-stdio.json',JSON.stringify({observedAt:new Date().toISOString(),transport:'local child-process stdio',frames},null,2)+'\n')
 console.log('Verified',next,'correlated exchanges and one initialized notification.')
}finally{clearTimeout(deadline);const ended=once(proc,'exit');proc.stdin.end();await ended}
