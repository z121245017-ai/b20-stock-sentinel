import React,{useEffect,useRef,useState} from 'react'
import { findStock,type Catalog,type Stock } from '../../core/catalog.ts'
import { valuation,type Basis } from '../../core/valuation.ts'
import { defaults,evaluate,type Policy } from '../../core/guard.ts'
import type { Clock,Oracle } from '../../core/nav.ts'
import { reportRow,toCsv,type ReportRow } from '../../core/report.ts'
import { fixed } from '../../core/fixed.ts'
import { Bits,format,niceDate,save } from './ui.tsx'

export function Picker({catalog,stock,choose}:{catalog:Catalog;stock:Stock;choose:(s:Stock)=>void}) {
  return <div className="picker"><label>Instrument<select aria-label="Instrument" value={stock.contract} onChange={e=>choose(findStock(catalog,e.target.value))}>{catalog.stocks.map(s=><option key={s.contract} value={s.contract}>{s.ticker} · {s.name}</option>)}</select></label><div className="presets" aria-label="Instrument presets">{['SNDKc','PMc','ANTc','SPCXc','NVDAc'].filter(t=>catalog.stocks.some(s=>s.ticker===t)).map(t=><button key={t} aria-pressed={t===stock.ticker} onClick={()=>choose(findStock(catalog,t))}>{t}</button>)}</div></div>
}
type Props={catalog:Catalog;stock:Stock;choose:(s:Stock)=>void;raw:string;setRaw:(s:string)=>void;clock:Clock;oracle:Oracle}
type WalletResult={status:string;reason?:string;position?:{rawBalanceUnits:string;shareEquivalent:string;totalSupplyUnits:string;uiMethod:string;balancesAgree:boolean}|null;receipt?:{block?:string;failures?:string[];endpoint?:string};nav?:{state:string}}
export async function readLocal(path:string,timeout=13500) {
  if (!navigator.onLine || location.protocol==='file:') throw Error('OFFLINE_OR_FILE')
  const r=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(timeout)})
  if(!r.ok)throw Error('READ_UNAVAILABLE')
  const x=await r.json(); if(x.error)throw Error(x.error);return x
}
export type ScenarioDraft = {basis: Basis; price: string}
export const defaultPolicyDraft = {
  drift: String(defaults.maxMultiplierDriftBps), age: String(defaults.maxNavAgeMinutes),
  cap: defaults.maxPositionUsd, doc: defaults.requireProspectus, pause: defaults.allowPaused
}
export type PolicyDraft = typeof defaultPolicyDraft
export type ExportPair = {key:string; rows:ReportRow[]}
type ReconcileProps = Props & {
  scenario: ScenarioDraft; onScenario:(draft:ScenarioDraft)=>void; onPolicy:()=>void
  fileMode:boolean; onLiveHelp:()=>void
}
export function Reconcile({catalog,stock,choose,raw,setRaw,scenario,onScenario,onPolicy,fileMode,onLiveHelp}:ReconcileProps) {
  const {basis,price}=scenario
  const [wallet,setWallet]=useState(''),[busy,setBusy]=useState(false),[result,setResult]=useState<WalletResult|null>(null)
  const epoch=useRef(0)
  useEffect(()=>{epoch.current++;setResult(null);setBusy(false);return ()=>{epoch.current++}},[stock.contract,catalog.source])
  let v:ReturnType<typeof valuation>|null=null,err=''
  try {v=valuation(stock,raw,basis,price)} catch(e){err=(e as Error).message}
  const rpc=async()=>{
    const id=++epoch.current;setBusy(true);setResult(null)
    try {const r=await readLocal('/api/wallet?'+new URLSearchParams({ticker:stock.contract,wallet}),23000);if(epoch.current===id)setResult(r)}
    catch {if(epoch.current===id)setResult({status:'UNKNOWN',reason:'RPC unavailable. The snapshot contains no wallet balances.'})}
    finally {if(epoch.current===id)setBusy(false)}
  }
  const simulation=basis==='SIMULATED_SHARE_PRICE'
  return <>
    <div className="sectionhead"><div><span className="kicker">Units &amp; reference values</span><h1>Position reconciliation</h1></div></div>
    <Picker catalog={catalog} stock={stock} choose={choose}/>
    <div className="workspace"><section className="panel result" id="reconciled-value"><div className="panel-title"><h2>{stock.ticker} reconciliation</h2><span className="signal">{simulation?'Local simulation':'API reference'}</span></div>
    {err?<p role="alert" className="error">{err}</p>:v&&<><div className="bigval">{v.mispricing_pct===null?'—':v.mispricing_pct+'%'}<small>{v.mispricing_pct===null?'USD gap unavailable':fixed(v.mispricing_pct)<0n?'overstatement of corrected value':fixed(v.mispricing_pct)===0n?'difference from reference value':'understatement of corrected value'}</small></div>
    <div className="comparison"><div><span>Naive ERC-20 agent</span><strong>{v.naive_erc20_usd===null?'Unknown':'$'+format(v.naive_erc20_usd)}</strong></div><div><span>B20 Sentinel</span><strong>{v.true_b20_usd===null?'Unknown':'$'+format(v.true_b20_usd)}</strong></div></div>
    <dl><dt>Token balance</dt><dd>{v.normalized_tokens}</dd><dt>Shares at UI precision</dt><dd>{v.share_equivalent_ui}</dd><dt>Multiplier</dt><dd>{v.multiplier}×</dd><dt>Valuation gap</dt><dd>{v.mispricing_delta_usd===null?'Unknown':'$'+format(v.mispricing_delta_usd)}</dd></dl>
    <p className="hint">{simulation?'The scenario values each underlying share at the price you entered.':'Both columns use the same token-level NAV. Multiplying this price by the share balance would count the multiplier twice.'}</p><button className="primary policy-link" onClick={onPolicy}><span>Check {stock.ticker} policy</span><span aria-hidden="true">→</span></button><small className="guard-basis">The guard uses official token NAV for this balance.</small></>}</section>
    <section className="panel controls"><h2>Valuation inputs</h2><label>Raw balance units<input aria-label="Raw balance units" inputMode="numeric" value={raw} onChange={e=>setRaw(e.target.value)}/></label><span className="hint">10^{stock.decimals} raw units = 1 token.</span>
    <label>Price basis<select value={basis} onChange={e=>onScenario({...scenario,basis:e.target.value as Basis})}><option value="SIMULATED_SHARE_PRICE">Local scenario · USD per share</option><option value="TOKEN_NAV">Coinbase NAV · USD per token</option></select></label>
    {simulation?<label>Simulated USD per share<input value={price} inputMode="decimal" onChange={e=>onScenario({...scenario,price:e.target.value})}/></label>:<div className="note">Token NAV includes the multiplier. The API last reported {stock.nav?'$'+format(stock.nav,8):'no price'}.</div>}
    <a className="return-result" href="#reconciled-value">View reconciliation ↑</a></section></div>
    <section className="panel wallet"><h2>Read a public Base balance</h2>{fileMode?<><p>Wallet reads are available in the locally served terminal.</p><button onClick={onLiveHelp}>Show local server setup</button></>:<><p>Queries a verified contract at one mainnet block. A failed read leaves the balance unknown.</p><form onSubmit={e=>{e.preventDefault();void rpc()}}><label>Public address<input aria-label="Public Base address" value={wallet} placeholder="0x…" onChange={e=>{epoch.current++;setBusy(false);setWallet(e.target.value);setResult(null)}}/></label><button className="primary" disabled={busy||!/^0x[0-9a-fA-F]{40}$/.test(wallet)}>{busy?'Reading block…':'Read public balance'}</button></form>
    {result&&<div role="status" className="note"><b>{result.status==='READ'?'Live Base RPC':result.status==='MISMATCH'?'RPC reconciliation mismatch':'Balance unknown'}</b>{result.position?<><dl><dt>Pinned block</dt><dd>{result.receipt?.block}</dd><dt>Raw balance</dt><dd>{result.position.rawBalanceUnits}</dd><dt>{result.position.uiMethod}</dt><dd>{result.position.shareEquivalent} shares</dd><dt>Onchain supply (raw)</dt><dd>{result.position.totalSupplyUnits}</dd></dl>{result.status==='READ'&&<button onClick={()=>setRaw(result.position!.rawBalanceUnits)}>Use these raw units in scenario</button>}</>:<p>{result.reason??result.receipt?.failures?.join(', ')??'Read unavailable'}</p>}</div>}</>}
    </section>
  </>
}
type LabProps = Props & {
  draft:PolicyDraft; onDraft:(draft:PolicyDraft)=>void; exportPair:React.RefObject<ExportPair|null>
}
export function Lab({catalog,stock,choose,raw,setRaw,clock,oracle,draft,onDraft,exportPair}:LabProps) {
  const {drift,age,cap,doc,pause}=draft
  const integer=(s:string)=>/^\d+$/.test(s)?Number(s):NaN
  const policy:Policy={ticker:stock.ticker,rawBalanceUnits:raw,maxMultiplierDriftBps:integer(drift),maxNavAgeMinutes:integer(age),maxPositionUsd:cap,requireProspectus:doc,allowPaused:pause}
  let g:ReturnType<typeof evaluate>|null=null,err=''
  try {g=evaluate(catalog,stock,policy,clock,oracle)}catch(e){err=(e as Error).message}
  const call={jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'b20_evaluate_agent_guard',arguments:policy}}
  const exportOne=(fmt:'json'|'csv')=>{if(!g)return
    const key=JSON.stringify([catalog.source,catalog.capturedAt,stock.contract,policy,oracle,g.decision,g.reasons,g.nav.state])
    if(exportPair.current?.key!==key)exportPair.current={key,rows:[reportRow(catalog,stock,policy,clock,oracle)]}
    const rows=exportPair.current.rows
    save('b20-guard-'+stock.ticker+'.'+fmt,fmt==='json'?JSON.stringify(rows,null,2):toCsv(rows),fmt==='json'?'application/json':'text/csv')}
  return <><div className="sectionhead"><div><span className="kicker">Local policy simulation</span><h1>Agent policy lab</h1></div></div><Picker catalog={catalog} stock={stock} choose={choose}/>
    <div className="workspace"><section className="panel verdict" id="policy-decision"><div className="panel-title"><h2>Policy decision</h2><span className="signal">{catalog.source==='FROZEN_API'?'Historical replay':'Local verdict'}</span></div>{err||!g?<p role="alert" className="error">{err||'Invalid policy'}</p>:<><div className={'verdict-word '+g.decision.toLowerCase()}>{g.decision}</div><div className="reason-list">{g.reasons.length?g.reasons.map(r=><code key={r}>{r}</code>):<span>All configured checks passed at the evaluation clock.</span>}</div><dl><dt>Corrected shares</dt><dd>{g.safeShareEquivalent??'Unknown'}</dd><dt>Reference value</dt><dd>{g.values?.true_b20_usd==null?'Unknown':'$'+format(g.values.true_b20_usd)}</dd><dt>NAV freshness</dt><dd><Bits state={g.nav.state}/></dd><dt>Chainlink read</dt><dd>{g.nav.oracleStatus}</dd><dt>Evaluated at</dt><dd>{niceDate(g.evaluatedAt)}</dd></dl>
    <div className="actions"><button onClick={()=>exportOne('json')}>Export JSON ↓</button><button onClick={()=>exportOne('csv')}>Export CSV ↓</button></div></>}</section>
    <section className="panel controls"><h2>Pre-trade guard</h2><label>Raw balance units<input value={raw} inputMode="numeric" onChange={e=>setRaw(e.target.value)}/></label><label>Max multiplier drift (bps)<input value={drift} inputMode="numeric" onChange={e=>onDraft({...draft,drift:e.target.value})}/></label><label>Max NAV age (minutes)<input value={age} inputMode="numeric" onChange={e=>onDraft({...draft,age:e.target.value})}/></label><label>Max position (USD)<input value={cap} inputMode="decimal" onChange={e=>onDraft({...draft,cap:e.target.value})}/></label>
    <label className="check"><input type="checkbox" checked={doc} onChange={e=>onDraft({...draft,doc:e.target.checked})}/>Require verified prospectus and ADGM ISIN</label><label className="check"><input type="checkbox" checked={pause} onChange={e=>onDraft({...draft,pause:e.target.checked})}/>Allow reported pauses with warning</label><div><button onClick={()=>onDraft({...defaultPolicyDraft})}>Restore default limits and checks</button></div><a className="return-result" href="#policy-decision">View policy decision ↑</a></section></div>
    <section className="panel"><div className="panel-title"><h2>MCP tool call</h2><span className="mono muted">stdio · JSON-RPC 2.0</span></div>{g?<pre data-testid="tool-call">{JSON.stringify(call,null,2)}</pre>:<p>Complete the policy inputs to generate a tool call.</p>}<details><summary>Full decision JSON</summary><pre data-testid="decision-json">{JSON.stringify(g??{error:err},null,2)}</pre></details></section>
    </>
}
