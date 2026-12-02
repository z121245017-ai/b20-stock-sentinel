import { keccak_256 } from '@noble/hashes/sha3.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { addressPattern, type Stock } from './catalog.ts'
import { decimal, WAD } from './fixed.ts'
import type { Oracle } from './nav.ts'
export type Network = 'base'|'base-sepolia'
const nets = {base:{id:8453,urls:['https://mainnet.base.org','https://base-rpc.publicnode.com']},'base-sepolia':{id:84532,urls:['https://sepolia.base.org']}}
export const selector = (signature:string) => '0x'+bytesToHex(keccak_256(new TextEncoder().encode(signature))).slice(0,8)
const sel = Object.fromEntries(['balanceOf(address)','balanceOfUI(address)','scaledBalanceOf(address)','totalSupply()','multiplier()','latestRoundData()','decimals()'].map(s=>[s,selector(s)]))
type Request = (method:'eth_call'|'eth_chainId'|'eth_blockNumber',params:unknown[])=>Promise<string>
function words(hex:string, count:number) {
  if (!new RegExp('^0x[0-9a-f]{'+count*64+'}$','i').test(hex)) throw Error('MALFORMED_ABI_HEX')
  return Array.from({length:count},(_,i)=>BigInt('0x'+hex.slice(2+i*64,66+i*64)))
}
function quantity(v:string) {
  if (!/^0x(?:0|[1-9a-f][0-9a-f]*)$/i.test(v) || v.length>66) throw Error('MALFORMED_RPC_QUANTITY')
  return BigInt(v)
}
const iso = (seconds:bigint) => {
  if (seconds < 0n || seconds > 253402300799n) throw Error('INVALID_RPC_TIMESTAMP')
  return new Date(Number(seconds)*1000).toISOString()
}
function safeCode(e:unknown) {
  if (e instanceof Error && /^[A-Z][A-Z_0-9]+$/.test(e.message)) return e.message
  return e instanceof Error && ['TimeoutError','AbortError'].includes(e.name) ? 'RPC_TIMEOUT' : 'RPC_UNAVAILABLE'
}
export function reader(network:Network='base', http: typeof fetch = fetch, timeout = 4000) {
  const config = nets[network]
  if (!config) throw Error('UNSUPPORTED_NETWORK')
  async function pinned<T>(fn:(req:Request,block:string)=>Promise<T>) {
    const failures: string[] = []
    for (const endpoint of config.urls) {
      try {
        let id = 0
        const signal = AbortSignal.timeout(timeout)
        const request:Request = async (method,params)=>{
          const requestId=++id
          const reply=await http(endpoint,{method:'POST',headers:{'Content-Type':'application/json','User-Agent':'Mozilla/5.0 B20-Stock-Sentinel/1.0'},body:JSON.stringify({jsonrpc:'2.0',id:requestId,method,params}),signal})
          if (!reply.ok) throw Error('RPC_HTTP_'+reply.status)
          const json=await reply.json()
          if (json.jsonrpc!=='2.0' || json.id!==requestId) throw Error('MALFORMED_RPC_ENVELOPE')
          if (json.error) throw Error('RPC_METHOD_ERROR')
          if (typeof json.result!=='string') throw Error('MALFORMED_RPC_RESULT')
          return json.result
        }
        const chain=quantity(await request('eth_chainId',[]))
        if (chain!==BigInt(config.id)) throw Error('CHAIN_ID_MISMATCH')
        const block=await request('eth_blockNumber',[]); quantity(block)
        const result=await fn(request,block)
        return {status:'READ' as const,source:'LIVE_RPC' as const,network,chainId:config.id,endpoint,block,observedAt:new Date().toISOString(),result}
      } catch(e) { failures.push(safeCode(e)) }
    }
    return {status:'UNAVAILABLE' as const,source:'LIVE_RPC' as const,network,chainId:config.id,failures,observedAt:new Date().toISOString(),result:null}
  }
  const probe = () => pinned(async()=>({verified:true}))
  async function inspect(s:Stock, wallet?:string, withFeed=true) {
    if (wallet !== undefined && !addressPattern.test(wallet)) throw Error('INVALID_PUBLIC_ADDRESS')
    if (network!=='base') return {status:'UNAVAILABLE' as const, source:'LIVE_RPC' as const, network, chainId:config.id,failures:['NO_VERIFIED_B20_REGISTRY_ON_NETWORK'], observedAt:new Date().toISOString(),result:null}
    return pinned(async(req,block)=>{
      const call = async (to:string,sig:string,count=1,arg='') => {
        const hex=await req('eth_call',[{to,data:sel[sig]+arg},block])
        if (hex==='0x') throw Error('EMPTY_METHOD_RETURN')
        return words(hex,count)
      }
      async function balance() {
        if (wallet===undefined) return null
        const arg=wallet.slice(2).toLowerCase().padStart(64,'0')
        const uiCall = async () => {
          try { return {method:'balanceOfUI', value:(await call(s.contract,'balanceOfUI(address)',1,arg))[0]} }
          catch(e) { if (!(e instanceof Error) || !['RPC_METHOD_ERROR','EMPTY_METHOD_RETURN'].includes(e.message)) throw e
            return {method:'scaledBalanceOf',value:(await call(s.contract,'scaledBalanceOf(address)',1,arg))[0]} }
        }
        const [[raw],ui,[supply],[mult]] = await Promise.all([call(s.contract,'balanceOf(address)',1,arg),uiCall(),call(s.contract,'totalSupply()'),call(s.contract,'multiplier()')])
        if (mult<=0n) throw Error('INVALID_ONCHAIN_MULTIPLIER')
        return {wallet, contract:s.contract, rawBalanceUnits:raw.toString(), uiBalanceUnits:ui.value.toString(), uiMethod:ui.method,
          shareEquivalent:decimal(ui.value,s.decimals), totalSupplyUnits:supply.toString(), onchainMultiplier:decimal(mult),
          balancesAgree:raw*mult/WAD===ui.value, multiplierWad:mult.toString()}
      }
      async function oracle():Promise<Oracle> {
        if (!withFeed) return {status:'NOT_READ'}
        if (!s.feed) return {status:'UNMAPPED'}
        const [data,[precision]] = await Promise.all([call(s.feed,'latestRoundData()',5),call(s.feed,'decimals()')])
        if (precision>18n || data[0] >= 1n<<80n || data[4] >= 1n<<80n) throw Error('INVALID_CHAINLINK_ABI')
        return {status:'READ',round:{roundId:data[0].toString(),price:decimal(BigInt.asIntN(256,data[1]),Number(precision)),startedAt:iso(data[2]),updatedAt:iso(data[3]),answeredInRound:data[4].toString(),feed:s.feed,block}}
      }
      const [position,feed,standalone] = await Promise.all([balance(),oracle(),wallet===undefined?call(s.contract,'multiplier()'):null])
      const m = position ? BigInt(position.multiplierWad) : standalone![0]
      if (m<=0n) throw Error('INVALID_ONCHAIN_MULTIPLIER')
      return {position,oracle:{...feed,tokenMultiplier:{value:decimal(m),block}}}
    })
  }
  return {probe,inspect}
}
export type Inspection = Awaited<ReturnType<ReturnType<typeof reader>['inspect']>>
export function readOracle(receipt:Inspection):Oracle {
  return receipt.status==='READ' ? receipt.result.oracle : {status:'UNAVAILABLE',reason:receipt.failures?.join('|') || 'RPC_UNAVAILABLE'}
}
