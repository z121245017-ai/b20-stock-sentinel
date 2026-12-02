import React from 'react'
import { decimal, fixed, roundRatio } from '../../core/fixed.ts'
export const short = (s:string) => s.slice(0,8)+'…'+s.slice(-6)
export function format(value:string|null|undefined, places=2) {
  if(value==null) return '—'
  const factor=10n**BigInt(18-places)
  let text:string
  try { text=decimal(roundRatio(fixed(value),factor),places,false) } catch { return value }
  const [whole,frac]=text.split('.')
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g,',') + (frac!==undefined?'.'+frac:'')
}
export function niceDate(t:string|null) {return t?t.replace('T',' ').replace(/(?:\.\d+)?Z$/,' UTC'):'—'}
export function save(name:string,body:string,type:string) {
  const url=URL.createObjectURL(new Blob([body],{type})),a=document.createElement('a')
  a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500)
}
export function Metric({label,children,detail}:{label:string;children:React.ReactNode;detail?:string}) {
  return <div className="metric"><span>{label}</span><strong>{children}</strong>{detail&&<small>{detail}</small>}</div>
}
export function Bits({state}:{state:string}) {
  const css=state==='FRESH'||state==='ALLOW'?'good':state==='MISSING_API_NAV'?'missing':state==='BLOCK'||state==='STALE_CRITICAL'||state==='CHAINLINK_DIVERGENCE'?'danger':'warn'
  return <span className={'bits '+css}><i/>{state.replaceAll('_',' ').toLowerCase()}</span>
}
export const notice='Read-only research & agent guardrail tool only; Coinbase B20 tokenized stocks are available only to eligible non-US jurisdictions; no trading execution or custody'
