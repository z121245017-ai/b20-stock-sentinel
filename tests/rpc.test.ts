import {it,expect,describe,vi} from 'vitest'
import {reader,selector,readOracle} from '../core/rpc.ts'
import {openFrozen,provider,capture} from '../core/source.ts'
import {findStock} from '../core/catalog.ts'
import {service} from '../core/tools.ts'
import {navStatus} from '../core/nav.ts'
const {catalog,snap}=openFrozen(),s=findStock(catalog,'SNDKc'),wallet=catalog.registry!.factory
const word=(n:bigint)=>BigInt.asUintN(256,n).toString(16).padStart(64,'0')
const calls:{method:string;params:unknown[];endpoint:string}[]=[]
type Patch={ui?:string;chain?:string;price?:bigint}
function mockRpc(p:Patch={}):typeof fetch {
  return async(input,options)=>{
    const {id,method,params}=JSON.parse(String(options?.body));calls.push({method,params,endpoint:String(input)})
    let result:string
    if(method==='eth_chainId')result=p.chain??'0x2105'
    else if(method==='eth_blockNumber')result='0x123'
    else{
      const signature=params[0].data.slice(0,10)
      const values:Record<string,string>={
        'balanceOf(address)':'0x'+word(200000000n),'balanceOfUI(address)':p.ui??'0x'+word(1600000000n),'scaledBalanceOf(address)':'0x'+word(1600000000n),
        'totalSupply()':'0x'+word(999999999999n),'multiplier()':'0x'+word(8n*10n**18n),'decimals()':'0x'+word(8n),
        'latestRoundData()':'0x'+[2n,p.price??10000000000n,1796178090n,1796178091n,2n].map(word).join('')
      }
      const key=Object.keys(values).find(k=>selector(k)===signature)
      if(!key)throw Error('unexpected selector');result=values[key]
    }
    return Response.json({jsonrpc:'2.0',id,result})
  }
}
describe('read-only RPC adapter',()=>{
 it('verifies network identity, selectors, all read values and a single explicit block',async()=>{
  calls.length=0;const r=await reader('base',mockRpc()).inspect(s,wallet)
  expect(selector('balanceOf(address)')).toBe('0x70a08231');expect(selector('latestRoundData()')).toBe('0xfeaf968c')
  expect(r.result?.position).toMatchObject({rawBalanceUnits:'200000000',shareEquivalent:'16',uiMethod:'balanceOfUI',balancesAgree:true})
  expect(readOracle(r)).toMatchObject({status:'READ',round:{price:'100',block:'0x123'}})
  expect(new Set(calls.map(c=>c.method))).toEqual(new Set(['eth_chainId','eth_blockNumber','eth_call']))
  expect(calls.filter(c=>c.method==='eth_call').every(c=>c.params[1]==='0x123')).toBe(true)
 })
 it('only uses the canonical UI alias on an unsupported method',async()=>{
  expect((await reader('base',mockRpc({ui:'0x'})).inspect(s,wallet)).result?.position?.uiMethod).toBe('scaledBalanceOf')
  const r=await reader('base',mockRpc({ui:'0xxyz'})).inspect(s,wallet)
  expect(r.result).toBeNull();expect(r.failures).toContain('MALFORMED_ABI_HEX')
 })
 it('decodes signed negative Chainlink int256 and the guard rejects it',async()=>{
  const r=await reader('base',mockRpc({price:-100000000n})).inspect(s)
  expect(readOracle(r)).toMatchObject({round:{price:'-1'}});expect(navStatus(s,{now:catalog.capturedAt},60,readOracle(r)).reasons).toContain('INVALID_CHAINLINK_PRICE')
 })
 it('falls through 403 to another endpoint, and reports unknown if both fail',async()=>{
  const ok=mockRpc(),retry:typeof fetch=(url,opts)=>String(url).includes('mainnet.base.org')?Promise.resolve(new Response('',{status:403})):ok(url,opts)
  expect((await reader('base',retry).inspect(s,wallet)).endpoint).toBe('https://base-rpc.publicnode.com')
  const r=await reader('base',async()=>new Response('',{status:403})).inspect(s,wallet)
  expect(r.failures).toEqual(['RPC_HTTP_403','RPC_HTTP_403']);expect(r.result).toBeNull()
 })
 it('bounds actual abort time and reports RPC timeout twice without a fabricated balance',async()=>{
  const hang:typeof fetch=async(_url,opts)=>new Promise((_,reject)=>opts!.signal!.addEventListener('abort',()=>reject(opts!.signal!.reason),{once:true}))
  const r=await reader('base',hang,8).inspect(s,wallet);expect(r.failures).toEqual(['RPC_TIMEOUT','RPC_TIMEOUT']);expect(r.result).toBeNull()
 })
 it('rejects malformed RPC envelope, malformed quantity and a wrong chain',async()=>{
  const invalid=await reader('base',async()=>Response.json({jsonrpc:'2.0',id:999,result:'0x1'})).probe()
  expect(invalid.failures).toContain('MALFORMED_RPC_ENVELOPE')
  expect((await reader('base',mockRpc({chain:'0xzz'})).probe()).failures).toContain('MALFORMED_RPC_QUANTITY')
  expect((await reader('base',mockRpc({chain:'0x1'})).probe()).failures).toContain('CHAIN_ID_MISMATCH')
 })
 it('never interprets a mainnet B20 address as a Sepolia token',async()=>{
  expect((await reader('base-sepolia',mockRpc({chain:'0x14a34'})).probe()).status).toBe('READ')
  expect((await reader('base-sepolia',mockRpc()).inspect(s,wallet)).failures).toContain('NO_VERIFIED_B20_REGISTRY_ON_NETWORK')
  await expect(reader().inspect(s,'0x123')).rejects.toThrow('INVALID_PUBLIC_ADDRESS')
 })
})
describe('data provider degradation and clock',()=>{
 it('resolves the next-page chain and retains exact source hashes',async()=>{
  const byUrl=new Map([...Object.values(snap.sources),...snap.stockPages].map(x=>[x.url,x.body]))
  const http:typeof fetch=async u=>new Response(byUrl.get(String(u)),{status:byUrl.has(String(u))?200:404})
  const sample=await capture(http);expect(sample.stockPages).toHaveLength(4);expect(sample.sources.stocks.sha256).toBe(snap.sources.stocks.sha256)
 })
 it('fails clearly on a repeated API cursor',async()=>{
  const body=snap.sources.stocks.body
  await expect(capture(async()=>new Response(body))).rejects.toThrow('INVALID_PAGINATION')
 })
 it('falls back to a verified full capture after malformed JSON or HTTP 403',async()=>{
  for(const response of [()=>new Response('{'),()=>new Response('',{status:403})]){
    const c=await provider(true,undefined,async()=>response()).current();expect(c.source).toBe('FROZEN_FALLBACK');expect(c.stocks).toHaveLength(435)
  }
 })
 it('keeps a high-water clock between live readings',()=>{
  const ctx=provider(false),c={...catalog,source:'LIVE_API' as const},t=Date.parse(c.capturedAt)+10000
  const spy=vi.spyOn(Date,'now').mockReturnValue(t)
  try{ctx.clock(c);spy.mockReturnValue(t-1);expect(navStatus(s,ctx.clock(c),60).reasons).toContain('CLOCK_ROLLBACK_OR_INVALID')}finally{spy.mockRestore()}
 })
 it('offline wallet and network tools explicitly decline to synthesize balances or block data',async()=>{
  const api=service(provider(false));expect(await api.wallet('SNDKc',wallet)).toMatchObject({status:'UNKNOWN',position:null,reason:'WALLET_NOT_IN_SNAPSHOT'})
  expect(await api.network()).toMatchObject({status:'NOT_READ'})
 })
})
