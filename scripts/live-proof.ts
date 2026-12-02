import { writeFileSync } from 'node:fs'
import { API, findStock, parseSource } from '../core/catalog.ts'
import { openFrozen, sha } from '../core/source.ts'
import { reader } from '../core/rpc.ts'
import { navStatus } from '../core/nav.ts'
const {catalog}=openFrozen(), stock=findStock(catalog,'SNDKc')
const wallet=catalog.registry!.factory
const http=async(url:string)=>{
  const r=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0 B20-Stock-Sentinel/1.0'},signal:AbortSignal.timeout(10000)})
  const body=await r.text()
  if (!r.ok) throw Error('HTTP_'+r.status)
  return {url,httpStatus:r.status,fetchedAt:new Date().toISOString(),sha256:sha(body),body}
}
const [meta,supply,receipt,sepolia]=await Promise.all([http(API+'/metadata/SNDKc'),http(API+'/total-supply/'+stock.contract),reader().inspect(stock,wallet),reader('base-sepolia').probe()])
const now=new Date().toISOString()
writeFileSync('verification/public-endpoints.json',JSON.stringify({metadata:meta,totalSupply:supply,normalizedSupply:parseSource(supply.body)},null,2)+'\n')
writeFileSync('verification/live-rpc.json',JSON.stringify({observedAt:now,accountRole:'Issuer-published Base token factory address used as the public sample account',stock:stock.ticker,apiCapturedAt:catalog.capturedAt,mainnet:receipt,sepolia,
  comparison:receipt.status==='READ'?navStatus(stock,{now},60,receipt.result.oracle):null},null,2)+'\n')
console.log(stock.ticker,receipt.status,receipt.result,sepolia.status)
