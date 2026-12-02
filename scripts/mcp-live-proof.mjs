import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import {writeFileSync} from 'node:fs'
const client=new Client({name:'release-check',version:'1.0.0'})
const env={}
for(const key of ['https_proxy','http_proxy','no_proxy','HTTPS_PROXY','HTTP_PROXY','NO_PROXY'])if(process.env[key])env[key]=process.env[key]
await client.connect(new StdioClientTransport({command:process.execPath,args:['mcp/index.ts','--live'],env,stderr:'pipe'}))
try{
 const proof={version:client.getServerVersion(),checkedAt:new Date().toISOString(),results:{}}
 for(const [name,args] of [
   ['b20_list_stocks',{scope:'all',limit:1}],['b20_check_nav_freshness',{ticker:'SNDKc'}],
   ['b20_inspect_wallet_exposure',{ticker:'SNDKc',wallet:'0x498581ff718922c3f8e6a244956af099b2652b2b'}],
   ['b20_evaluate_agent_guard',{ticker:'SNDKc',rawBalanceUnits:'100000000',maxMultiplierDriftBps:100,maxNavAgeMinutes:60,maxPositionUsd:'10000',allowPaused:false,requireProspectus:true}]]){
   const reply=await client.callTool({name,arguments:args});if(reply.isError)throw Error(name+' failed')
   const b=reply.structuredContent;proof.results[name]=b;console.log(name,b.source,b.status??b.state??b.decision??b.count)
 }
 if(proof.results.b20_list_stocks.source!=='LIVE_API'||proof.results.b20_inspect_wallet_exposure.status!=='READ'||proof.results.b20_check_nav_freshness.oracleStatus!=='READ')throw Error('Live evidence unavailable')
 writeFileSync('verification/mcp-live.json',JSON.stringify(proof,null,2)+'\n')
}finally{await client.close()}
