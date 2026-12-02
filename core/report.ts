import type { Catalog, Stock } from './catalog.ts'
import { evaluate, defaults, type Policy } from './guard.ts'
import type { Clock, Oracle } from './nav.ts'
export function reportRow(c: Catalog, s: Stock, params: Omit<Policy,'ticker'>, clock: Clock, oracle?: Oracle) {
  const g = evaluate(c,s,{...params,ticker:s.ticker},clock,oracle), v = g.values
  return {
    ticker:s.ticker, contract:s.contract, dataset:c.source, captured_at:c.capturedAt, evaluated_at:clock.now,
    decision_context:g.decisionContext, raw_balance_units:params.rawBalanceUnits, decimals:String(s.decimals), multiplier:g.values?.multiplier??s.multiplier, api_multiplier:s.multiplier, onchain_multiplier:g.multiplierEvidence.onchain?.value??null, multiplier_block:g.multiplierEvidence.onchain?.block??null, multiplier_comparison:g.multiplierEvidence.comparison,
    share_equivalent_ui:g.safeShareEquivalent, price_basis:'TOKEN_NAV', nav_price_usd:s.nav, nav_updated_at:s.updatedAt,
    naive_erc20_usd:v?.naive_erc20_usd ?? null, true_b20_usd:v?.true_b20_usd ?? null, mispricing_delta_usd:v?.mispricing_delta_usd ?? null,
    mispricing_bps:v?.mispricing_bps ?? null, share_unit_mismatch_pct:v?.unit_mismatch_pct ?? null, multiplier_drift_bps:v?.multiplier_drift_bps ?? null,
    supply_tokens:s.supply, first_mint:s.firstMint, adgm_isin:s.adgmIsin, underlying_isin:s.isin,
    primary_pdf:s.documents.find(d=>d.type==='primary')?.url ?? null, paused_features:s.paused.join('|'), chainlink_feed:s.feed,
    oracle_status:g.nav.oracleStatus, nav_status:g.nav.state, decision:g.decision, reasons:g.reasons.join('|'),
    max_nav_age_minutes:String(params.maxNavAgeMinutes), max_multiplier_drift_bps:String(params.maxMultiplierDriftBps),
    max_position_usd:params.maxPositionUsd, require_prospectus:String(params.requireProspectus), allow_paused:String(params.allowPaused)
  }
}
export type ReportRow = ReturnType<typeof reportRow>
export function report(c: Catalog,clock:Clock,params=defaults) { return c.stocks.map(s=>reportRow(c,s,params,clock)) }
/** RFC 4180. Null is an empty unquoted cell, empty string is a quoted empty cell. */
export function toCsv(rows: ReportRow[]) {
  if (!rows.length) return ''
  const fields = Object.keys(rows[0]) as (keyof ReportRow)[]
  const cell = (v:string|null) => v === null ? '' : '"' + v.replaceAll('"','""') + '"'
  return [fields.join(','), ...rows.map(r=>fields.map(f=>cell(r[f])).join(','))].join('\r\n') + '\r\n'
}
