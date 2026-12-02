import { hasProspectus, validAdgmIsin, type Catalog, type Stock } from './catalog.ts'
import { WAD, fixed, unsigned, abs, compareMultiplier } from './fixed.ts'
import { navStatus, utc, type Clock, type Oracle } from './nav.ts'
import { factor, valuation } from './valuation.ts'

export interface Policy {ticker: string; rawBalanceUnits: string; maxMultiplierDriftBps: number; maxNavAgeMinutes: number; maxPositionUsd: string; requireProspectus: boolean; allowPaused: boolean}
export const defaults = {rawBalanceUnits:'100000000', maxMultiplierDriftBps:100, maxNavAgeMinutes:60, maxPositionUsd:'10000', requireProspectus:true, allowPaused:false}
export function evaluate(c: Catalog, s: Stock, p: Policy, clock: Clock, oracle: Oracle = {status:'NOT_READ'}) {
  const block: string[] = [], warn: string[] = []
  let values: ReturnType<typeof valuation>|null = null
  const nav = navStatus(s,clock,p.maxNavAgeMinutes,oracle)
  block.push(...nav.reasons)
  if (!Number.isSafeInteger(p.maxMultiplierDriftBps) || p.maxMultiplierDriftBps < 0 ||
      typeof p.requireProspectus !== 'boolean' || typeof p.allowPaused !== 'boolean') throw Error('INVALID_GUARD_POLICY')
  const cap = fixed(p.maxPositionUsd)
  if (cap < 0n) throw Error('INVALID_POSITION_CAP')
  const raw = unsigned(p.rawBalanceUnits)
  const apiMultiplier=s.multiplier, tokenMultiplier=oracle.tokenMultiplier
  let multiplierComparison:string|null=null
  let m: bigint|null = null
  try { m = factor(s) } catch { block.push('INVALID_MULTIPLIER') }
  if (c.source==='LIVE_API' && !tokenMultiplier) block.push('ONCHAIN_MULTIPLIER_UNVERIFIED')
  if (tokenMultiplier && m!==null) {
    try {
      const onchain=factor({...s,multiplier:tokenMultiplier.value})
      multiplierComparison=compareMultiplier(m,onchain)
      if (multiplierComparison==='MATERIAL_DIFFERENCE') block.push('API_ONCHAIN_MULTIPLIER_MISMATCH')
      m=onchain
      s={...s,multiplier:tokenMultiplier.value}
    } catch { m=null;block.push('INVALID_ONCHAIN_MULTIPLIER') }
  }
  if (m !== null) {
    if (abs(m-WAD)*10000n > BigInt(p.maxMultiplierDriftBps)*WAD) block.push('MULTIPLIER_DRIFT_LIMIT')
    try { values = valuation(s,p.rawBalanceUnits) } catch { block.push('UNUSABLE_VALUATION') }
  }
  if (s.nav && !nav.reasons.includes('INVALID_API_PRICE') && raw*fixed(s.nav) > cap*(10n**BigInt(s.decimals))) block.push('POSITION_CAP_EXCEEDED')
  if (s.paused.length) (p.allowPaused ? warn : block).push(p.allowPaused ? 'PAUSE_OVERRIDE' : 'PAUSED_FEATURES')
  if (!hasProspectus(s)) (p.requireProspectus ? block : warn).push('PRIMARY_PROSPECTUS_MISSING')
  if (!validAdgmIsin(s.adgmIsin)) (p.requireProspectus ? block : warn).push('ADGM_ISIN_MISSING_OR_INVALID')
  if (!s.firstMint || !Number.isFinite(utc(s.firstMint)) || utc(s.firstMint) > utc(clock.now)) block.push('FIRST_MINT_UNCONFIRMED')
  if (fixed(s.supply) <= 0n) block.push('NO_POSITIVE_SUPPLY')
  if (!c.registry) block.push('BASE_REGISTRY_UNVERIFIED')
  if (c.source === 'FROZEN_FALLBACK') block.push('LIVE_DATA_UNAVAILABLE')
  if (c.source === 'LIVE_API' && s.feed && oracle.status === 'NOT_READ') block.push('CHAINLINK_READ_REQUIRED')
  if (!s.feed || oracle.status === 'UNMAPPED') warn.push('NO_CHAINLINK_MAPPING')
  const unique = (a: string[]) => [...new Set(a)]
  return {decision: block.length ? 'BLOCK' as const : warn.length ? 'WARN' as const : 'ALLOW' as const,
    reasons: unique([...block,...warn]), blockReasons: unique(block), warnings: unique(warn),
    safeShareEquivalent: values?.share_equivalent_ui ?? (m === null ? null : valuation({...s,nav:null},p.rawBalanceUnits).share_equivalent_ui),
    multiplierEvidence:{apiMultiplier,onchain:tokenMultiplier??null,comparison:multiplierComparison},
    values, nav, source: c.source, decisionContext: c.source === 'FROZEN_API' ? 'HISTORICAL_POLICY_REPLAY' : 'LOCAL_POLICY_EVALUATION',
    evaluatedAt: clock.now, capturedAt: c.capturedAt, policy: p, registry: c.registry,
    evidence: {contract: s.contract, isin: s.isin, adgmIsin:s.adgmIsin, firstMint:s.firstMint, supply:s.supply, pausedFeatures:s.paused, prospectuses:s.documents, feed:s.feed}}
}
