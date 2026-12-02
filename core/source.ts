import { setGlobalProxyFromEnv } from 'node:http'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { API, catalogOf, type Catalog, type RecordSource, type Snapshot } from './catalog.ts'
import type { Clock } from './nav.ts'
// Honour a user's existing proxy settings without persisting endpoint credentials.
if (process.env.https_proxy || process.env.HTTPS_PROXY) setGlobalProxyFromEnv()
export const defaultFile = new URL('../data/b20_snapshot_20261202.json',import.meta.url)
export const sha = (bytes: string|Buffer) => createHash('sha256').update(bytes).digest('hex')
export function openFrozen(file: string|URL = defaultFile) {
  const bytes = readFileSync(file), digest = sha(bytes)
  const sidecar = file instanceof URL ? new URL(file.href + '.sha256') : file + '.sha256'
  if (readFileSync(sidecar,'utf8').split(/\s/)[0] !== digest) throw Error('SNAPSHOT_FILE_HASH_MISMATCH')
  const snap: Snapshot = JSON.parse(bytes.toString('utf8'))
  for (const rec of [...Object.values(snap.sources),...snap.stockPages]) {
    if (rec.httpStatus !== 200 || sha(rec.body) !== rec.sha256) throw Error('SNAPSHOT_SOURCE_HASH_MISMATCH')
  }
  return {snap, catalog:catalogOf(snap,'FROZEN_API',digest)}
}
export async function capture(http: typeof fetch = fetch, timeout = 10000): Promise<Snapshot> {
  const signal = AbortSignal.timeout(timeout)
  async function get(url: string):Promise<RecordSource> {
    const r = await http(url,{headers:{Accept:'application/json','User-Agent':'Mozilla/5.0 B20-Stock-Sentinel/1.0'},signal})
    if (!r.ok) throw Error('COINBASE_HTTP_' + r.status)
    const body = await r.text()
    return {url, httpStatus:r.status, sha256:sha(body),body,fetchedAt:new Date().toISOString()}
  }
  const [stocks,chains,navFeeds,prospectuses] = await Promise.all([API,API+'/chains',API+'/nav-feeds',API+'/prospectuses'].map(get))
  const stockPages:RecordSource[] = [], cursors = new Set<string>()
  let cursor = JSON.parse(stocks.body).next_page_token
  while (cursor) {
    if (typeof cursor !== 'string' || cursors.has(cursor) || cursors.size >= 100) throw Error('INVALID_PAGINATION')
    cursors.add(cursor)
    const page = await get(API+'?'+new URLSearchParams({page_token:cursor}))
    stockPages.push(page); cursor = JSON.parse(page.body).next_page_token
  }
  return {schemaVersion:1,capturedAt:new Date().toISOString(),sources:{stocks,chains,navFeeds,prospectuses},stockPages}
}
export function provider(live: boolean, file: string|URL = defaultFile, http:typeof fetch = fetch) {
  const frozen = openFrozen(file).catalog
  let pending: Promise<Catalog>|null = null, cached:Catalog|null = null, lastTime = 0
  async function current(): Promise<Catalog> {
    if (!live) return frozen
    if (cached && Date.now() >= Date.parse(cached.capturedAt) && Date.now()-Date.parse(cached.capturedAt)<15000) return cached
    if (!pending) pending = capture(http).then(s => {
      cached = catalogOf(s,'LIVE_API',null); return cached
    }).catch((e: Error) => ({...frozen,source:'FROZEN_FALLBACK' as const,warning:e.name === 'TimeoutError' ? 'COINBASE_TIMEOUT' : 'COINBASE_LIVE_UNAVAILABLE'})).finally(()=>{ pending=null })
    return pending
  }
  function clock(c:Catalog):Clock {
    if (c.source === 'FROZEN_API') return {now:c.capturedAt,floor:c.capturedAt}
    const now = Date.now(), floor = Math.max(lastTime,Date.parse(c.capturedAt))
    lastTime = Math.max(now,floor)
    return {now:new Date(now).toISOString(),floor:new Date(floor).toISOString()}
  }
  return {current,clock}
}
