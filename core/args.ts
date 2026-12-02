import { parseArgs } from 'node:util'
import { z } from 'zod'
export const raw=z.string().regex(/^(0|[1-9]\d{0,77})$/)
const usd=z.string().max(120).regex(/^\d+(?:\.\d{1,18})?$/)
const ticker=z.string().min(1).max(90)
const whole=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
export const policySchema=z.object({ticker,rawBalanceUnits:raw,maxMultiplierDriftBps:whole,maxNavAgeMinutes:whole.max(525600),maxPositionUsd:usd,requireProspectus:z.boolean(),allowPaused:z.boolean()}).strict()
export const auditSchema=z.object({ticker,rawBalanceUnits:raw.optional(),basis:z.enum(['TOKEN_NAV','SIMULATED_SHARE_PRICE']).optional(),sharePriceUsd:usd.optional()}).strict()
export const walletSchema=z.object({ticker,wallet:z.string().regex(/^0x[0-9a-fA-F]{40}$/)}).strict()
export const navSchema=z.object({ticker,maxNavAgeMinutes:whole.max(525600).optional(),maxDivergenceBps:whole.max(10000).optional()}).strict()
export const listSchema=z.object({scope:z.enum(['first100','all']).optional(),offset:whole.optional(),limit:whole.min(1).max(4350).optional()}).strict()
export function argumentsOf(args:string[],cli=false) {
  const options = {live:{type:'boolean'},snapshot:{type:'boolean'},file:{type:'string'},network:{type:'string'},...(cli ? {
    ticker:{type:'string'},raw:{type:'string'},'share-price':{type:'string'},policy:{type:'string'},format:{type:'string'},wallet:{type:'string'},help:{type:'boolean'}
  }: {})} as Record<string,{type:'string'|'boolean'}>
  const {values:v,positionals} = parseArgs({args,options,strict:true,allowPositionals:cli})
  if (v.live && v.snapshot) throw Error('SELECT_ONE_DATA_MODE')
  const network=z.enum(['base','base-sepolia']).parse(v.network??'base')
  return {v,positionals,live:!!v.live,file:typeof v.file==='string'?v.file:undefined,network}
}
