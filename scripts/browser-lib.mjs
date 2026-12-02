import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {chromium} from 'playwright-core'
export const root=resolve(import.meta.dirname,'..')
export async function labBrowser(){
  const server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},stdio:['ignore','pipe','pipe']})
  let browser
  try {
    const first=await Promise.race([once(server.stdout,'data').then(([v])=>v.toString()),once(server,'exit').then(()=>{throw Error('Loopback server failed')})])
    const url=first.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];if(!url)throw Error('Loopback address unavailable')
    const installed=process.env.CHROME_PATH??['/usr/bin/chromium','/usr/bin/google-chrome','/usr/bin/chromium-browser'].find(existsSync)
    browser=await chromium.launch({...(installed?{executablePath:installed}:{channel:'chrome'}),headless:true,args:['--disable-background-networking','--disable-component-update','--no-first-run','--disable-sync']})
    const close=async()=>{try{await browser.close()}finally{server.kill()}}
    return {browser,url,close}
  }catch(e){server.kill();if(browser)await browser.close();throw e}
}
export const sleep=ms=>new Promise(r=>setTimeout(r,ms))
export async function downloadText(page,button) {
  const [file]=await Promise.all([page.waitForEvent('download'),button.click()])
  const stream=await file.createReadStream(),chunks=[]
  for await(const chunk of stream)chunks.push(chunk)
  return Buffer.concat(chunks).toString()
}
