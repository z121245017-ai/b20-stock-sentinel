import React, { useEffect, useMemo } from 'react'
import { hasProspectus, type Catalog, type Stock } from '../../core/catalog.ts'
import { WAD, abs, fixed } from '../../core/fixed.ts'
import { navStatus, type Clock } from '../../core/nav.ts'
import { valuation } from '../../core/valuation.ts'
import { Bits, Metric, format, niceDate, short } from './ui.tsx'

export const defaultRadarView = { scope: 'first', search: '', filter: 'all', sort: 'drift', page: 0 }
export type RadarView = typeof defaultRadarView
type RadarProps = {
  catalog: Catalog; selected: Stock; clock: Clock; view: RadarView
  onView: (view: RadarView) => void; onSelect: (stock: Stock) => void; onInspect: (stock: Stock) => void
}

const filters = [
  ['all','All instruments'], ['drift','Multiplier drift'], ['fresh','Fresh API NAV'], ['stale','Stale API NAV'],
  ['missing','Missing API NAV'], ['positive','Positive supply'], ['zero','Zero supply'],
  ['covered','Primary filing'], ['uncovered','Unverified filing']
]
const sorts = [['drift','Largest drift'], ['age','Missing / oldest NAV'], ['supply','Largest supply'], ['docs','Filing coverage'], ['ticker','Ticker A–Z']]
const drift = (s: Stock) => abs(fixed(s.multiplier) - WAD)

function InstrumentFile({stock, onInspect}: {stock: Stock; onInspect: (stock: Stock) => void}) {
  const units = (10n ** BigInt(stock.decimals)).toString()
  let example: ReturnType<typeof valuation> | null = null
  try { example = valuation(stock, units, 'SIMULATED_SHARE_PRICE', '100') } catch { /* An invalid conversion stays unavailable. */ }
  const gap = example?.mispricing_pct
  const signedGap = gap ? fixed(gap) : 0n
  const primary = stock.documents.find(d => d.type === 'primary')
  return <section className="panel focus" aria-label="Selected instrument">
    <div className="panel-title"><span className="kicker">Selected instrument</span><span className="mono">Base · 8453</span></div>
    <div className="asset-title" aria-live="polite"><h2>{stock.ticker}</h2><span>{stock.name}</span></div>
    {example ? <>
      <p className="unit-equation">1 token <span>=</span> <strong>{example.share_equivalent_ui}</strong> {example.share_equivalent_ui === '1' ? 'share' : 'shares'}</p>
      <div className="case-prices">
        <p>Local scenario · $100 per underlying share</p>
        <div><span>Naive agent</span><strong>{'$'+format(example.naive_erc20_usd)}</strong></div>
        <div><span>Share-adjusted</span><strong>{'$'+format(example.true_b20_usd)}</strong></div>
        {gap && signedGap!==0n && <p className="case-gap">Naive valuation is <strong>{gap.replace(/^-/, '')}%</strong> {signedGap>0n?'below':'above'} the share-adjusted value.</p>}
      </div>
    </> : <p className="conversion-error">Share conversion unavailable for this multiplier.</p>}
    <button className="primary" onClick={() => onInspect(stock)}>Reconcile {stock.ticker} <span aria-hidden="true">→</span></button>
    <details><summary>Token NAV &amp; issuer evidence</summary>
      <dl><dt>Official token NAV</dt><dd>{stock.nav ? '$'+format(stock.nav,8) : 'Unavailable'}</dd>
        <dt>ADGM ISIN</dt><dd>{stock.adgmIsin ?? 'Unavailable'}</dd>
        <dt>Primary filing</dt><dd>{primary ? <a href={primary.url} target="_blank" rel="noreferrer">ADGM PDF ↗</a> : 'Unverified'}</dd>
        <dt>Issued supply</dt><dd>{format(stock.supply)}</dd></dl>
      <div className="evidence"><b>Token</b> {stock.contract}<br/><b>Feed</b> {stock.feed ?? 'Unmapped'}<br/>
        <b>First mint</b> {niceDate(stock.firstMint)}<br/><b>Paused features</b> {stock.paused.join(', ') || 'None reported'}<br/>
        <b>Underlying ISIN</b> {stock.isin ?? 'Unavailable'}</div>
    </details>
  </section>
}

export function Radar({catalog, selected, clock, view, onView, onSelect, onInspect}: RadarProps) {
  const {scope, search, filter, sort, page} = view
  const scoped = useMemo(() => scope === 'first' ? catalog.stocks.filter(s=>s.page === 1) : catalog.stocks, [catalog,scope])
  const index = useMemo(() => new Map(scoped.map(s => [s.contract,navStatus(s,clock,60)])), [scoped,clock.now,clock.floor])
  const list = useMemo(() => {
    const q = search.trim().toLowerCase()
    const rows = scoped.filter(s => {
      if (q && ![s.name,s.ticker,s.contract].some(x=>x.toLowerCase().includes(q))) return false
      switch (filter) {
        case 'drift': return drift(s)>0n
        case 'fresh': return index.get(s.contract)?.state === 'FRESH'
        case 'missing': return !s.nav
        case 'stale': return index.get(s.contract)?.state.startsWith('STALE')
        case 'covered': return hasProspectus(s)
        case 'uncovered': return !hasProspectus(s)
        case 'positive': return fixed(s.supply)>0n
        case 'zero': return fixed(s.supply)===0n
        default: return true
      }
    })
    const rank = (s: Stock) => {
      if(sort==='supply') return fixed(s.supply)
      if(sort==='age') return BigInt(index.get(s.contract)?.ageSeconds ?? Number.MAX_SAFE_INTEGER)
      if(sort==='docs') return hasProspectus(s) ? 1n : 0n
      return drift(s)
    }
    return rows.sort((a,b) => {
      if(sort!=='ticker') {
        const x=rank(a), y=rank(b)
        if(x!==y) return x>y ? -1 : 1
      }
      return a.ticker.localeCompare(b.ticker)
    })
  },[scoped,index,search,filter,sort])
  const active = list.find(s=>s.contract===selected.contract) ?? list[0]
  useEffect(() => {
    if(active && active.contract!==selected.contract) onSelect(active)
  },[active,selected.contract,onSelect])
  const maxPage = Math.max(0,Math.ceil(list.length/9)-1), current = Math.min(page,maxPage)
  const setFilter = (patch: Partial<RadarView>) => onView({...view,...patch,page:0})
  function moveFocus(event: React.KeyboardEvent<HTMLDivElement>) {
    const button=event.target
    if(!(button instanceof HTMLButtonElement)) return
    const grid=event.currentTarget, count=list.length
    const i=Number(button.dataset.index)
    const cols=getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length
    const destinations: Record<string,number> = {
      ArrowRight:i+1,ArrowLeft:i-1,ArrowDown:i+cols,ArrowUp:i-cols,Home:0,End:count-1
    }
    if(!(event.key in destinations)) return
    event.preventDefault()
    const next=Math.max(0,Math.min(count-1,destinations[event.key]))
    onSelect(list[next])
    grid.querySelector<HTMLButtonElement>('[data-index="'+next+'"]')?.focus()
  }
  const covered=scoped.filter(s=>s.nav!==null).length, drifted=scoped.filter(s=>drift(s)>0n).length
  return <>
    <div className="sectionhead"><div><span className="kicker">Asset coverage</span><h1>Risk radar</h1></div>
      <label className="control">Catalogue scope<select aria-label="Catalogue scope" value={scope} onChange={e=>setFilter({scope:e.target.value})}>
        <option value="first">First API page · {catalog.firstPageCount}</option><option value="all">Entire catalogue · {catalog.stocks.length}</option></select></label></div>
    <div className="radar-layout">
      {active ? <InstrumentFile stock={active} onInspect={onInspect}/> :
        <section className="panel focus empty-file" aria-label="Selected instrument"><h2>No instrument selected</h2><p>Change the search or filter to inspect a matching contract.</p>
          <button onClick={()=>setFilter({search:'',filter:'all'})}>Clear filters</button></section>}
      <section className="panel coverage"><div className="panel-title"><h2>Coverage matrix</h2><span className="mono muted" role="status">{list.length} {list.length===1?'match':'matches'}</span></div>
        <div className="filters">
          <label>Search<input type="search" aria-label="Search instruments" placeholder="Ticker, issuer or address" value={search} onChange={e=>setFilter({search:e.target.value})}/></label>
          <label>Filter<select aria-label="Filter instruments" value={filter} onChange={e=>setFilter({filter:e.target.value})}>{filters.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
          <label>Sort by<select aria-label="Sort instruments" value={sort} onChange={e=>setFilter({sort:e.target.value})}>{sorts.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
        </div>
        <div className="matrix-scroll"><div className="matrix" role="group" aria-label="NAV coverage matrix" aria-describedby="matrix-help" onKeyDown={moveFocus}>
          {list.map((s,i)=>{
            const state=index.get(s.contract)!.state
            const color=state==='FRESH'?'fresh':state==='MISSING_API_NAV'?'missing':'stale'
            const chosen=s.contract===active?.contract
            return <button key={s.contract} data-index={i} className={'tile '+color+(chosen?' selected':'')+(drift(s)>0n?' drift':'')}
              title={s.ticker+' · '+state+' · ×'+s.multiplier} aria-label={'Inspect '+s.ticker}
              aria-description={state.replaceAll('_',' ')+'; multiplier '+s.multiplier} aria-pressed={chosen}
              tabIndex={chosen?0:-1} onClick={()=>onSelect(s)}/>
          })}
        </div></div>
        <span className="sr-only" id="matrix-help">Use arrow keys to inspect instruments, Home or End to jump, and Tab to leave the matrix.</span>
        {!list.length&&<p className="empty">No instruments match these filters.</p>}
        <div className="legend"><span><i className="fresh"/>Fresh</span><span><i className="stale"/>Age flag</span><span><i className="missing"/>No NAV</span><span><b>•</b>Multiplier ≠ 1</span></div>
      </section>
    </div>
    <div className="metrics"><Metric label="In scope" detail={'of '+catalog.stocks.length+' listed contracts'}>{scoped.length}</Metric>
      <Metric label="API NAV coverage" detail="token-level reference">{covered}<em> / {scoped.length}</em></Metric>
      <Metric label="Multiplier ≠ 1" detail="share conversion required">{drifted}</Metric>
      <Metric label="Primary prospectus" detail="ticker and underlying ISIN match">{scoped.filter(hasProspectus).length}<em> / {scoped.length}</em></Metric></div>
    <section className="panel ledger"><div className="panel-title"><h2>Instrument ledger</h2><span className="mono muted">{list.length} {list.length===1?'match':'matches'}</span></div>
      <table><thead><tr><th>Instrument</th><th>Multiplier</th><th className="optional">Token NAV</th><th>NAV status</th><th className="optional">Contract</th></tr></thead>
        <tbody>{list.slice(current*9,current*9+9).map(s=><tr key={s.contract} className={s.contract===active?.contract?'active':''}>
          <td><button className="stocklink" onClick={()=>onSelect(s)}>{s.ticker}</button><small>{s.name}</small></td>
          <td className="mono">{format(s.multiplier,4)}</td><td className="optional mono">{s.nav?'$'+format(s.nav):'—'}</td>
          <td><Bits state={index.get(s.contract)!.state}/></td><td className="optional mono">{short(s.contract)}</td></tr>)}</tbody></table>
      {list.length>0&&<div className="pager"><span>Page {current+1} of {maxPage+1}</span>
        <button disabled={current===0} onClick={()=>onView({...view,page:current-1})}>Previous</button>
        <button disabled={current===maxPage} onClick={()=>onView({...view,page:current+1})}>Next</button></div>}
    </section>
  </>
}
