import { fixed } from './fixed.ts'

export const API = 'https://api.coinbase.com/v1/tokenized-stocks'
export const addressPattern = /^0x[0-9a-f]{40}$/i
export const isContract = (s: unknown): s is string => typeof s === 'string' && addressPattern.test(s) && !/^0x0{40}$/i.test(s)
export type RecordSource = {url: string; fetchedAt: string; httpStatus: number; sha256: string; body: string}
export type Snapshot = {schemaVersion: number; capturedAt: string; sources: Record<'stocks'|'chains'|'navFeeds'|'prospectuses', RecordSource>; stockPages: RecordSource[]}
export type Origin = 'FROZEN_API'|'LIVE_API'|'FROZEN_FALLBACK'
export interface Stock {
  ticker: string; name: string; contract: string; decimals: number; supply: string; multiplier: string
  isin: string|null; adgmIsin: string|null; firstMint: string|null; paused: string[]
  nav: string|null; updatedAt: string|null; feed: string|null
  documents: {url: string; type: string; date: string}[]; page: number
}
export interface Catalog {
  source: Origin; capturedAt: string; firstPageCount: number; stocks: Stock[]
  registry: {policy: string; manager: string; factory: string}|null
  receipts: Omit<RecordSource,'body'>[]; snapshotSha256: string|null; warning?: string
}

/** Node 24's parse-source context preserves numeric lexemes before binary conversion. */
export function parseSource(text: string) {
  return JSON.parse(text, ((_key: string, value: unknown, ctx?: {source?: string}) => {
    if (typeof value !== 'number') return value
    if (!ctx?.source) throw Error('LOSSLESS_JSON_UNSUPPORTED')
    return ctx.source
  }) as Parameters<typeof JSON.parse>[1])
}
type Fields = Record<string, unknown>
function records(obj: Fields, key: string): Fields[] {
  const a = obj[key]
  if (!Array.isArray(a) || a.some(v => v === null || typeof v !== 'object' || Array.isArray(v))) throw Error('INVALID_API_SCHEMA_' + key)
  return a
}
const string = (v: unknown) => typeof v === 'string' && v.length > 0 ? v : null
const required = (v: unknown) => { const s = string(v); if (!s) throw Error('INVALID_API_SCHEMA'); return s }
export function validAdgmIsin(id: string|null) {
  if (!id || !/^AE[A-Z0-9]{9}[0-9]$/.test(id)) return false
  const digits = [...id].map(ch => /[A-Z]/.test(ch) ? String(ch.charCodeAt(0)-55) : ch).join('')
  const sum = [...digits].reverse().reduce((total,ch,i)=>{
    const n = Number(ch)*(i%2 ? 2 : 1)
    return total + (n>9 ? n-9 : n)
  },0)
  return sum%10 === 0
}
export const hasProspectus = (s: Stock) => s.documents.some(d => d.type === 'primary')

export function catalogOf(snap: Snapshot, source: Origin, hash: string|null): Catalog {
  if (snap.schemaVersion !== 1 || !Number.isFinite(Date.parse(snap.capturedAt))) throw Error('INVALID_SNAPSHOT')
  const {stocks, chains, navFeeds, prospectuses} = snap.sources
  const allSources = [stocks, chains, navFeeds, prospectuses, ...snap.stockPages]
  const receipts = allSources.map(({body: _body, ...fields}) => fields)
  const registryRow = records(parseSource(chains.body), 'chains').find(x => x.chain_id === '8453')
  const registry = registryRow && [registryRow.policy_registry_address,registryRow.token_supply_manager_address,registryRow.token_factory_address].every(isContract)
    ? {policy: String(registryRow.policy_registry_address), manager: String(registryRow.token_supply_manager_address), factory: String(registryRow.token_factory_address)} : null
  const feeds = new Map<string,string>()
  for (const row of records(parseSource(navFeeds.body), 'nav_feeds')) {
    if (!isContract(row.contract_address) || !isContract(row.nav_feed_address)) throw Error('INVALID_FEED_MAPPING')
    const key = row.contract_address.toLowerCase()
    if (feeds.has(key)) throw Error('DUPLICATE_FEED')
    feeds.set(key,row.nav_feed_address)
  }
  const documents = new Map<string, Stock['documents']>()
  for (const row of records(parseSource(prospectuses.body), 'prospectuses')) {
    if (!string(row.isin)) continue // A ticker alone cannot establish document identity.
    const key = required(row.ticker).toUpperCase() + '/' + required(row.isin)
    const docs = records(row,'documents').flatMap(d => {
      const url = string(d.url)
      if (!url || !/^https:\/\/(?:www\.)?adgm\.com\/[^?#]+\.pdf(?:[?#].*)?$/i.test(url)) return []
      return [{url, type: required(d.type), date: required(d.approval_date)}]
    })
    documents.set(key,[...(documents.get(key) ?? []), ...docs])
  }
  const seen = new Set<string>()
  const pages = [stocks, ...snap.stockPages].map(entry => parseSource(entry.body))
  if (pages.at(-1)?.next_page_token) throw Error('INCOMPLETE_CATALOG')
  const items = pages.flatMap((body, index) => records(body,'tokens').map(row => {
    const contract = required(row.contract_address), ticker = required(row.symbol), isin = string(row.isin)
    if (!isContract(contract) || seen.has(contract.toLowerCase())) throw Error('INVALID_OR_DUPLICATE_CONTRACT')
    seen.add(contract.toLowerCase())
    const decimals = Number(row.decimals)
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18 || row.decimals == null) throw Error('INVALID_TOKEN_DECIMALS')
    if (row.paused_features != null && (!Array.isArray(row.paused_features) || row.paused_features.some(v => typeof v !== 'string'))) throw Error('INVALID_PAUSE_FEATURES')
    const supply = string(row.total_supply) ?? '0'
    if (fixed(supply) < 0n) throw Error('INVALID_SUPPLY')
    return {contract, ticker, name: required(row.name), decimals, supply, multiplier: string(row.multiplier) ?? '0',
      isin, adgmIsin: string(row.adgm_isin), firstMint: string(row.first_mint_date), paused: (row.paused_features ?? []) as string[],
      nav: string(row.nav_price), updatedAt: string(row.nav_price_updated_at), feed: feeds.get(contract.toLowerCase()) ?? null,
      documents: documents.get(ticker.toUpperCase() + '/' + isin) ?? [], page: index + 1}
  }))
  return {source, capturedAt: snap.capturedAt, firstPageCount: pages[0].tokens.length, stocks: items, registry, receipts, snapshotSha256: hash}
}

export function findStock(c: Catalog, id: string): Stock {
  const key = id.toLowerCase()
  const matches = c.stocks.filter(s => s.contract.toLowerCase() === key || s.ticker.toLowerCase() === key)
  if (matches.length !== 1) throw Error(matches.length ? 'AMBIGUOUS_TICKER_USE_CONTRACT' : 'UNKNOWN_STOCK')
  return matches[0]
}
