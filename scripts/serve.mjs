import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'
import { apiRoute } from './http.ts'
const dir=resolve(import.meta.dirname,'../dist')
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.woff2':'font/woff2','.txt':'text/plain; charset=utf-8','.json':'application/json','.ico':'image/x-icon','.svg':'image/svg+xml'}
const port=Number(process.env.PORT??4173)
const server=createServer((req,res)=>apiRoute(req,res,async()=>{
  if (req.method!=='GET'&&req.method!=='HEAD') {res.writeHead(405);res.end();return}
  try {
    const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname)
    const path=resolve(dir,'.'+(pathname==='/'?'/index.html':pathname))
    if (!path.startsWith(dir+sep)) {res.writeHead(400); res.end();return}
    const body=await readFile(path)
    res.writeHead(200,{'Content-Type':mime[extname(path)]??'application/octet-stream'});res.end(req.method==='HEAD'?undefined:body)
  } catch {res.writeHead(404);res.end()}
}))
server.listen(port,'127.0.0.1',()=>console.log('B20 terminal http://127.0.0.1:'+server.address().port))
