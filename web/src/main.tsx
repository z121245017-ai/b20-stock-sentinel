import React,{useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import frozen from 'virtual:b20-catalog'
import {type Catalog,type Stock} from '../../core/catalog.ts'
import {report,toCsv,type ReportRow} from '../../core/report.ts'
import type {Oracle} from '../../core/nav.ts'
import {Radar,defaultRadarView} from './Radar.tsx'
import {Lab,Reconcile,readLocal,defaultPolicyDraft,type ScenarioDraft,type ExportPair} from './Workbench.tsx'
import {niceDate,notice,save} from './ui.tsx'
import './styles.css'
const sections=['Risk radar','Reconciliation','Policy lab'] as const
type Tab=typeof sections[number]
function App(){
  const [tab,setTab]=useState<Tab>('Risk radar'),[c,setC]=useState<Catalog>(frozen),[selected,setSelected]=useState('SNDKc'),[raw,setRaw]=useState('100000000'),[loading,setLoading]=useState(false),[showEvidence,setEvidence]=useState(false)
  const [now,setNow]=useState(()=>Date.now()),[oracleRec,setOracle]=useState<{key:string;value:Oracle}|null>(null)
  const [policy,setPolicy]=useState(defaultPolicyDraft),[radar,setRadar]=useState(defaultRadarView)
  const [scenario,setScenario]=useState<ScenarioDraft>({basis:'SIMULATED_SHARE_PRICE',price:'100'})
  const [showLiveHelp,setShowLiveHelp]=useState(false)
  const fileMode=location.protocol==='file:'
  const request=useRef(0),highWater=useRef(0),guardExport=useRef<ExportPair|null>(null)
  const helpPanel=useRef<HTMLElement>(null)
  useLayoutEffect(()=>{if(showLiveHelp)helpPanel.current?.focus()},[showLiveHelp])
  function openLiveHelp(){
    if(showLiveHelp)helpPanel.current?.focus()
    else setShowLiveHelp(true)
  }
  const stock=c.stocks.find(s=>s.ticker===selected||s.contract===selected)??c.stocks[0]
  const selectOnRadar=useCallback((s:Stock)=>setSelected(s.contract),[])
  function choose(s:Stock) {
    if(s.contract===stock.contract)return
    setSelected(s.contract)
    // An explicit choice in the workbench must also be visible when returning to the radar.
    setRadar(v=>({...v,scope:s.page>1?'all':v.scope,search:'',filter:'all',page:0}))
  }
  const change=(t:Tab)=>{setTab(t);window.scrollTo({top:0,behavior:'instant'})}
  const fallback=(reason:string)=>setC({...frozen,source:'FROZEN_FALLBACK',warning:reason})
  async function live(){
    const id=++request.current;setLoading(true)
    try{const data=await readLocal('/api/catalog',13000);if(!Array.isArray(data.stocks)||!['LIVE_API','FROZEN_FALLBACK'].includes(data.source))throw Error('Invalid data')
      if(id===request.current){setNow(Date.now());setC(data)}}
    catch{if(id===request.current)fallback('COINBASE_LIVE_UNAVAILABLE')}
    finally{if(id===request.current)setLoading(false)}
  }
  useEffect(()=>{
    if(c.source==='FROZEN_API')return
    const tick=()=>{setNow(Date.now())}, timer=setInterval(tick,1000)
    const offline=()=>{if(c.source==='LIVE_API')fallback('CONNECTION_OFFLINE')}
    window.addEventListener('offline',offline);return()=>{clearInterval(timer);window.removeEventListener('offline',offline)}
  },[c.source])
  const clock=c.source==='FROZEN_API'?{now:c.capturedAt,floor:c.capturedAt}:{now:new Date(now).toISOString(),floor:new Date(Math.max(Date.parse(c.capturedAt),highWater.current)).toISOString()}
  useEffect(()=>{if(c.source!=='FROZEN_API')highWater.current=Math.max(highWater.current,now)},[now,c.source])
  const key=c.capturedAt+'/'+stock.contract
  useEffect(()=>{
    if(c.source!=='LIVE_API'||tab!=='Policy lab')return
    let cancelled=false
    const run=async()=>{try{const d=await readLocal('/api/oracle?'+new URLSearchParams({ticker:stock.contract}),23000);if(!cancelled)setOracle({key,value:d.oracle})}
      catch{if(!cancelled)setOracle({key,value:{status:'UNAVAILABLE',reason:'RPC_UNAVAILABLE'}})}}
    void run();return()=>{cancelled=true}
  },[key,c.source,tab,stock.feed,stock.contract])
  const oracle:Oracle=c.source==='LIVE_API'&&oracleRec?.key===key?oracleRec.value:{status:stock.feed?'NOT_READ':'UNMAPPED'}
  const source=c.source==='FROZEN_API'?'Frozen API snapshot':c.source==='LIVE_API'?'Live Coinbase API':'Fallback · frozen snapshot'
  const props={catalog:c,stock,choose,raw,setRaw,clock,oracle}
  const exportCache=useRef<{key:string;rows:Promise<ReportRow[]>}|null>(null)
  const [exportNote,setExportNote]=useState('')
  async function download(fmt:'json'|'csv'){
    const dataKey=c.source+'/'+c.capturedAt
    try {
      if(exportCache.current?.key!==dataKey){
        const rows=c.source==='LIVE_API'?readLocal('/api/report?'+new URLSearchParams({capture:c.capturedAt}),55000).then(r=>r.rows as ReportRow[]):Promise.resolve(report(c,clock))
        exportCache.current={key:dataKey,rows}
      }
      const rows=await exportCache.current.rows
      save('b20-catalogue.'+fmt,fmt==='csv'?toCsv(rows):JSON.stringify(rows,null,2),fmt==='csv'?'text/csv':'application/json')
      setExportNote('Exported '+rows.length+' rows at '+niceDate(rows[0].evaluated_at))
    }catch{exportCache.current=null;setExportNote('Live report unavailable. Refresh the catalogue or select the frozen snapshot.')}
  }
  return <><header><div className="bar"><div className="brand"><span className="mark" aria-hidden="true"><i/><i/><i/></span><span>B20 Stock <strong>Sentinel</strong></span></div><nav aria-label="Terminal views">{sections.map(t=><button key={t} aria-current={t===tab?'page':undefined} onClick={()=>change(t)}>{t}</button>)}</nav><span className="chain"><i/> Base mainnet</span></div></header>
  <main><div className="sourcebar"><div><span className={'source-dot '+(c.source==='FROZEN_FALLBACK'?'amber':'')}/><strong data-testid="source-mode">{source}</strong><span className="source-time">{niceDate(c.capturedAt)}</span></div><div className="source-actions"><button aria-expanded={showEvidence} onClick={()=>setEvidence(!showEvidence)}>Sources</button>{c.source!=='FROZEN_API'&&<button onClick={()=>{request.current++;setLoading(false);setC(frozen);setOracle(null)}}>Use snapshot</button>}{fileMode?<button aria-controls="live-setup" aria-expanded={showLiveHelp} onClick={()=>setShowLiveHelp(!showLiveHelp)}>Live setup</button>:<button disabled={loading} onClick={()=>void live()}>{loading?'Fetching…':c.source==='LIVE_API'?'Refresh live':'Read live'}</button>}</div></div>
  {fileMode&&showLiveHelp&&<section id="live-setup" className="panel live-setup" ref={helpPanel} tabIndex={-1} aria-label="Local server setup"><h2>Enable live reads</h2>
    <p>This file replays the frozen snapshot. From the extracted project folder, install the bundled dependencies once, then start the local server.</p>
    <pre>node scripts/install-offline.mjs{'\n'}npm run preview</pre><p>Open the loopback URL printed by the server for Coinbase and public wallet reads.</p></section>}
  {c.source==='FROZEN_FALLBACK'&&<div role="status" className="notice">Live data unavailable. Displaying the verified frozen capture. Live policy checks are blocked.</div>}
  {showEvidence&&<section className="panel sources"><h2>Data provenance</h2><p>{niceDate(c.capturedAt)} · {c.stocks.length} Base records across {c.receipts.length-3} stock pages.</p><div className="hash">Frozen file SHA-256 <code>{c.snapshotSha256??'Live capture · see individual source digests below'}</code></div><dl>{Object.entries(c.registry??{}).map(([k,v])=><React.Fragment key={k}><dt>Base {k}</dt><dd>{v}</dd></React.Fragment>)}</dl><details><summary>Source URLs, UTC timestamps and content hashes</summary>{c.receipts.map(r=><p key={r.url} className="audit-source"><a href={r.url} target="_blank" rel="noreferrer">{r.url}</a><br/>{niceDate(r.fetchedAt)}<br/>{r.sha256}</p>)}</details></section>}
  {tab==='Risk radar'?<><Radar catalog={c} selected={stock} clock={clock} view={radar} onView={setRadar} onSelect={selectOnRadar} onInspect={s=>{selectOnRadar(s);change('Reconciliation')}}/><section className="exports"><span>Full catalogue · default policy · {c.stocks.length} rows</span><button onClick={()=>download('json')}>All rows JSON ↓</button><button onClick={()=>download('csv')}>All rows CSV ↓</button>{exportNote&&<small role="status">{exportNote}</small>}</section></>:tab==='Reconciliation'?<Reconcile {...props} scenario={scenario} onScenario={setScenario} onPolicy={()=>change('Policy lab')} fileMode={fileMode} onLiveHelp={openLiveHelp}/>:<Lab {...props} draft={policy} onDraft={setPolicy} exportPair={guardExport}/>}
  </main><footer><strong>B20 Stock Sentinel</strong><p>{notice}</p></footer></>
}
createRoot(document.getElementById('root')!).render(<App/>)
