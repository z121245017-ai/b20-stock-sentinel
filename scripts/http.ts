import type { IncomingMessage, ServerResponse } from 'node:http'
import { provider } from '../core/source.ts'
import { service } from '../core/tools.ts'
import { findStock } from '../core/catalog.ts'
import { reader, readOracle } from '../core/rpc.ts'
import {catalogueReport} from '../core/live-report.ts'
import type {Catalog} from '../core/catalog.ts'
const ctx=provider(true), api=service(ctx)
const recent=new Map<string,Catalog>()
export async function apiRoute(req:IncomingMessage,res:ServerResponse,next:()=>void) {
  const u=new URL(req.url??'/','http://localhost')
  if (!u.pathname.startsWith('/api/')) return next()
  if (req.method!=='GET') {res.writeHead(405,{Allow:'GET'});res.end();return}
  res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store')
  try {
    const ticker=u.searchParams.get('ticker')??''
    if (u.pathname==='/api/catalog') {
      const c=await ctx.current()
      if (c.source==='LIVE_API') {
        recent.set(c.capturedAt,c)
        if(recent.size>8)recent.delete(recent.keys().next().value!)
      }
      res.end(JSON.stringify(c))
    } else if (u.pathname==='/api/report') {
      const c=recent.get(u.searchParams.get('capture')??'')
      if(!c)throw Error('CATALOGUE_CAPTURE_EXPIRED')
      res.end(JSON.stringify({rows:await catalogueReport(c,ctx.clock)}))
    }
    else if (u.pathname==='/api/wallet') res.end(JSON.stringify(await api.wallet(ticker,u.searchParams.get('wallet')??'')))
    else if (u.pathname==='/api/oracle') {
      const c=await ctx.current(),s=findStock(c,ticker)
      const oracle=c.source==='LIVE_API'?readOracle(await reader().inspect(s)):{status:'UNAVAILABLE',reason:'LIVE_DATA_UNAVAILABLE'}
      res.end(JSON.stringify({oracle,capturedAt:c.capturedAt}))
    } else {res.statusCode=404;res.end(JSON.stringify({error:'UNKNOWN_RESOURCE'}))}
  } catch(e) {res.end(JSON.stringify({error:e instanceof Error?e.message:'READ_UNAVAILABLE'}))}
}
