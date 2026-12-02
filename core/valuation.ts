import type { Stock } from './catalog.ts'
import { WAD, MAX_UINT, fixed, unsigned, abs, decimal, ratioString } from './fixed.ts'
export type Basis = 'TOKEN_NAV'|'SIMULATED_SHARE_PRICE'
export function factor(s: Stock) {
  const m = fixed(s.multiplier)
  if (m <= 0n || m > MAX_UINT) throw Error('INVALID_MULTIPLIER')
  return m
}
export function valuation(s: Stock, rawBalanceUnits: string, basis: Basis = 'TOKEN_NAV', sharePriceUsd?: string) {
  const raw = unsigned(rawBalanceUnits), m = factor(s), scale = 10n ** BigInt(s.decimals)
  const sourcePrice = basis === 'TOKEN_NAV' ? s.nav : sharePriceUsd
  const price = sourcePrice == null ? null : fixed(sourcePrice)
  if (price !== null && price <= 0n) throw Error('INVALID_PRICE')
  if (basis === 'SIMULATED_SHARE_PRICE' && price === null) throw Error('SHARE_PRICE_REQUIRED')
  const applied = basis === 'TOKEN_NAV' ? WAD : m
  const denominator = scale * WAD * WAD
  // Keep full products until final presentation. UI units follow the contract's floor.
  const naive = price === null ? null : raw * price * WAD
  const correct = price === null ? null : raw * price * applied
  const usd = (n: bigint|null) => n === null ? null : ratioString(n,denominator,18)
  const shareLoss = m - WAD
  return {
    ticker: s.ticker, contract: s.contract, basis, price_usd: sourcePrice ?? null,
    raw_balance_units: raw.toString(), normalized_tokens: decimal(raw,s.decimals), multiplier: s.multiplier,
    share_equivalent_ui: decimal(raw * m / WAD,s.decimals),
    naive_erc20_usd: usd(naive), true_b20_usd: usd(correct),
    mispricing_delta_usd: naive === null || correct === null ? null : usd(correct - naive),
    mispricing_bps: correct === null || correct === 0n || naive === null ? null : ratioString((correct - naive)*10000n,correct,6),
    mispricing_pct: correct === null || correct === 0n || naive === null ? null : ratioString((correct - naive)*100n,correct,2,false),
    unit_mismatch_pct: ratioString(shareLoss*100n,m,2,false),
    multiplier_drift_bps: ratioString(abs(shareLoss)*10000n,WAD,14),
  }
}
