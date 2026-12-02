import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { provider } from '../core/source.ts'
import { service } from '../core/tools.ts'
import { argumentsOf,policySchema,auditSchema,navSchema,walletSchema,listSchema } from '../core/args.ts'
const settings=argumentsOf(process.argv.slice(2))
const api=service(provider(settings.live,settings.file),settings.network)
const server=new McpServer({name:'b20-stock-sentinel',version:'1.0.0'},{instructions:'Read-only research. Offline ALLOW is a historical policy result. Fields marked SIMULATED_SHARE_PRICE are local scenarios.'})
const annotations={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:settings.live}
function deliver(result:object) {
  return {content:[{type:'text' as const,text:JSON.stringify(result)}],structuredContent:{...result}}
}
server.registerTool('b20_list_stocks',{description:'Page a verified Base catalogue. first100 is the original API first page. Returns registry-linked instruments and scope coverage.',inputSchema:listSchema,annotations},
  async a=>deliver(await api.list(a.scope,a.offset,a.limit)))
server.registerTool('b20_audit_multiplier_drift',{description:'Reconcile token units and share equivalents. TOKEN_NAV includes the multiplier. A simulated equity price is USD per underlying share.',inputSchema:auditSchema,annotations},
  async a=>deliver(await api.audit(a.ticker,a.rawBalanceUnits,a.basis,a.sharePriceUsd)))
server.registerTool('b20_check_nav_freshness',{description:'Assess reference age and compare a mapped Chainlink total-return round in live mode.',inputSchema:navSchema,annotations},
  async a=>deliver(await api.nav(a.ticker,a.maxNavAgeMinutes,a.maxDivergenceBps)))
server.registerTool('b20_evaluate_agent_guard',{description:'Evaluate a local read-only position policy. Returns ALLOW, WARN or BLOCK, reasons, evidence and corrected units.',inputSchema:policySchema,annotations},
  async a=>deliver(await api.guard(a)))
server.registerTool('b20_inspect_wallet_exposure',{description:'Read a public account for one verified B20 token at a pinned block. Snapshot or failed RPC yields an unknown balance.',inputSchema:walletSchema,annotations},
  async a=>deliver(await api.wallet(a.ticker,a.wallet)))
server.registerTool('b20_probe_network',{description:'Read chain ID and current block on the selected network. Snapshot mode reports NOT_READ.',inputSchema:z.object({}).strict(),annotations},
  async ()=>deliver(await api.network()))
await server.connect(new StdioServerTransport())
