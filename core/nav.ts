import type { Stock } from './catalog.ts'
import { fixed, abs, ratioString } from './fixed.ts'
export type NavState = 'FRESH'|'STALE_AFTER_HOURS'|'STALE_CRITICAL'|'MISSING_API_NAV'|'CHAINLINK_DIVERGENCE'
export type Round = {roundId: string; answeredInRound: string; price: string; updatedAt: string; startedAt: string; feed: string; block: string}
export type Oracle = ({status: 'NOT_READ'|'UNMAPPED'}|{status:'UNAVAILABLE'; reason: string}|{status:'READ'; round: Round}) & {tokenMultiplier?: {value:string;block:string}}
export interface Clock {now: string; floor?: string}
export function utc(value?: string|null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value)) return NaN
  const time = Date.parse(value)
  return Number.isFinite(time) && new Date(time).toISOString().slice(0,19) === value.slice(0,19) ? time : NaN
}
const eastern = new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York', weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
function outsideRegularHours(ms: number) {
  const parts = Object.fromEntries(eastern.formatToParts(ms).map(p => [p.type,p.value]))
  const minute = Number(parts.hour)*60 + Number(parts.minute)
  return ['Sat','Sun'].includes(parts.weekday) || minute < 570 || minute >= 960
}
export function navStatus(s: Stock, clock: Clock, maxMinutes: number, oracle: Oracle = {status:'NOT_READ'}, maxDivergenceBps = 100) {
  if (!Number.isSafeInteger(maxMinutes) || maxMinutes < 0 || maxMinutes > 525600 ||
      !Number.isSafeInteger(maxDivergenceBps) || maxDivergenceBps < 0 || maxDivergenceBps > 10000) throw Error('INVALID_NAV_POLICY')
  const now = utc(clock.now), floor = clock.floor ? utc(clock.floor) : null, stamp = utc(s.updatedAt)
  const reasons: string[] = []
  let state: NavState = 'FRESH', ageSeconds: number|null = null, gap: string|null = null
  const critical = (code: string) => { reasons.push(code); state = 'STALE_CRITICAL' }
  let price = 0n
  if (!s.nav) { state = 'MISSING_API_NAV'; reasons.push('MISSING_API_NAV') }
  else {
    try { price = fixed(s.nav) } catch { /* invalid numeric fields are blocked below */ }
    if (price <= 0n) critical('INVALID_API_PRICE')
    if (!Number.isFinite(stamp)) critical('INVALID_API_TIMESTAMP')
  }
  if (!Number.isFinite(now) || (floor !== null && (!Number.isFinite(floor) || now < floor))) critical('CLOCK_ROLLBACK_OR_INVALID')
  if (Number.isFinite(now) && Number.isFinite(stamp)) {
    ageSeconds = Math.floor((now-stamp)/1000)
    if (stamp > now) critical('FUTURE_API_TIMESTAMP')
    else if (now-stamp > maxMinutes*60000) {
      const offHours = outsideRegularHours(now) && now-stamp <= 72*3600000
      if (!reasons.length) state = offHours ? 'STALE_AFTER_HOURS' : 'STALE_CRITICAL'
      reasons.push(offHours ? 'NAV_AGE_AFTER_HOURS' : 'NAV_AGE_CRITICAL')
    }
  }
  if (oracle.status === 'UNAVAILABLE') critical('CHAINLINK_READ_UNAVAILABLE')
  if (oracle.status === 'READ') {
    const r = oracle.round, time = utc(r.updatedAt), start = utc(r.startedAt)
    let answer = 0n
    try { answer = fixed(r.price) } catch { /* fail closed */ }
    if (!s.feed || r.feed.toLowerCase() !== s.feed.toLowerCase()) critical('CHAINLINK_FEED_MISMATCH')
    if (answer <= 0n) critical('INVALID_CHAINLINK_PRICE')
    if (!/^[1-9]\d*$/.test(r.roundId) || !/^\d+$/.test(r.answeredInRound) || BigInt(r.answeredInRound) < BigInt(r.roundId)) critical('INCOMPLETE_CHAINLINK_ROUND')
    if (!Number.isFinite(time) || !Number.isFinite(start) || start > time || time <= 0) critical('INVALID_CHAINLINK_TIMESTAMP')
    else if (time > now) critical('FUTURE_CHAINLINK_TIMESTAMP')
    else if (now - time > maxMinutes*60000) critical('STALE_CHAINLINK')
    if (answer > 0n && price > 0n) {
      const diff = abs(answer-price)*10000n
      gap = ratioString(diff,price,6)
      if (diff > price * BigInt(maxDivergenceBps)) {
        if (state === 'FRESH' || state === 'STALE_AFTER_HOURS') state = 'CHAINLINK_DIVERGENCE'
        reasons.push('CHAINLINK_DIVERGENCE')
      }
    }
  }
  return {state: state as NavState, reasons, ageSeconds, maxNavAgeMinutes: maxMinutes, updatedAt: s.updatedAt,
    oracleStatus: oracle.status, oracle, divergenceBps: gap, maxDivergenceBps, evaluatedAt: clock.now}
}
