export const WAD = 10n ** 18n
export const MAX_UINT = (1n << 256n) - 1n

/** Parse the original JSON decimal lexeme, including scientific notation. */
export function fixed(input: string, places = 18): bigint {
  if (typeof input !== 'string' || input.length > 140) throw Error('INVALID_DECIMAL')
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:[Ee]([+-]?\d{1,3}))?$/.exec(input)
  if (!match) throw Error('INVALID_DECIMAL')
  const mantissa = BigInt(match[2] + (match[3] ?? ''))
  const exponent = places + Number(match[4] ?? 0) - (match[3]?.length ?? 0)
  if (Math.abs(exponent) > 150) throw Error('DECIMAL_OUT_OF_RANGE')
  const scale = 10n ** BigInt(Math.abs(exponent))
  if (exponent < 0 && mantissa % scale !== 0n) throw Error('EXCESS_PRECISION')
  const value = exponent < 0 ? mantissa / scale : mantissa * scale
  return match[1] ? -value : value
}

export function unsigned(input: string): bigint {
  if (typeof input !== 'string' || !/^(0|[1-9]\d{0,77})$/.test(input)) throw Error('INVALID_RAW_BALANCE')
  const units = BigInt(input)
  if (units > MAX_UINT) throw Error('INVALID_RAW_BALANCE')
  return units
}

export function decimal(units: bigint, places = 18, trim = true): string {
  const sign = units < 0n ? '-' : ''
  const digits = abs(units).toString().padStart(places + 1, '0')
  if (!places) return sign + digits
  const fraction = trim ? digits.slice(-places).replace(/0+$/, '') : digits.slice(-places)
  return sign + digits.slice(0, -places) + (fraction ? '.' + fraction : '')
}

export function compareMultiplier(api: bigint, chain: bigint) {
  if (api === chain) return 'EXACT'
  // REST publishes a JSON double. The contract WAD remains authoritative.
  return abs(api-chain)*(1n<<52n) <= abs(chain) ? 'WITHIN_API_NUMERIC_PRECISION' : 'MATERIAL_DIFFERENCE'
}

export function abs(n: bigint) { return n < 0n ? -n : n }
export function roundRatio(num: bigint, den: bigint): bigint {
  if (den <= 0n) throw Error('INVALID_DENOMINATOR')
  const rounded = (abs(num) * 2n + den) / (2n * den)
  return num < 0n ? -rounded : rounded
}

export function ratioString(num: bigint, den: bigint, places: number, trim = true) {
  return decimal(roundRatio(num * 10n ** BigInt(places), den), places, trim)
}
