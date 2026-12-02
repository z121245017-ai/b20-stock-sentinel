import { argumentsOf, policySchema, walletSchema } from '../core/args.ts'
import { openFrozen, provider, capture, sha } from '../core/source.ts'
import { service } from '../core/tools.ts'
import { defaults } from '../core/guard.ts'
import { toCsv } from '../core/report.ts'
import { catalogueReport } from '../core/live-report.ts'

const help = [
  'B20 Stock Sentinel | read-only research',
  'node cli/index.ts snapshot [--live]   (prints the full verifiable capture as JSON)',
  'node cli/index.ts audit --ticker SNDKc --raw 100000000 [--share-price 100]',
  'node cli/index.ts guard --ticker SNDKc [--raw 100000000] [--policy JSON]',
  'node cli/index.ts export --format json|csv|both [--raw 100000000] [--policy JSON]',
  'node cli/index.ts wallet --live --ticker SNDKc --wallet PUBLIC_ADDRESS',
  'node cli/index.ts network --live [--network base|base-sepolia]',
  'Default --snapshot. --file PATH selects a local snapshot with adjacent .sha256.',
].join('\n')
async function main() {
  const {v,positionals,live,file,network}=argumentsOf(process.argv.slice(2),true)
  if (v.help || !positionals.length) return console.log(help)
  if (positionals.length!==1) throw Error('ONE_COMMAND_REQUIRED')
  const ctx=provider(live,file),api=service(ctx,network),ticker=String(v.ticker??'SNDKc'),raw=String(v.raw??defaults.rawBalanceUnits)
  const command=positionals[0]
  const print=(data:unknown)=>process.stdout.write(JSON.stringify(data,null,2)+'\n')
  if (command==='snapshot') {
    // A requested live capture fails explicitly so a failed download cannot be frozen as new data.
    const snap=live ? await capture() : openFrozen(file).snap
    const text=JSON.stringify(snap,null,2)+'\n'
    process.stderr.write('sha256 '+sha(text)+'\n')
    process.stdout.write(text); return
  }
  if (command==='audit') return print(await api.audit(ticker,raw,v['share-price']!==undefined?'SIMULATED_SHARE_PRICE':'TOKEN_NAV',v['share-price'] as string|undefined))
  const policy=policySchema.parse({...defaults,ticker,rawBalanceUnits:raw,...(v.policy?JSON.parse(String(v.policy)):{})})
  if (command==='guard') return print(await api.guard(policy))
  if (command==='wallet') { const a=walletSchema.parse({ticker,wallet:v.wallet});return print(await api.wallet(a.ticker,a.wallet)) }
  if (command==='network') return print(await api.network())
  if (command==='export') {
    if (!['json','csv','both'].includes(String(v.format??'json'))) throw Error('UNKNOWN_EXPORT_FORMAT')
    const rows=await catalogueReport(await ctx.current(),ctx.clock,policy,network)
    if (v.format==='both') return print({rows,csv:toCsv(rows)})
    return v.format==='csv'?process.stdout.write(toCsv(rows)):print(rows)
  }
  throw Error('UNKNOWN_COMMAND')
}
main().catch(e=>{process.stderr.write(String(e.message)+'\n');process.exitCode=1})
