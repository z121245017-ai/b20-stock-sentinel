import {spawn,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,renameSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {performance} from 'node:perf_hooks'
import {labBrowser,downloadText,sleep} from './browser-lib.mjs'
import {openFrozen} from '../core/source.ts'

const crcl=openFrozen().catalog.stocks.find(stock=>stock.ticker==='CRCLc')
const duration=54, fps=12, scale=120/107
const width=1712, appHeight=856, captionHeight=107
const videoWidth=Math.round(width*scale), screenRows=Math.round(appHeight*scale), captionRows=Math.round(captionHeight*scale)
const {browser,url,close}=await labBrowser()
mkdirSync('.work',{recursive:true})
const temp=mkdtempSync('.work/capture-')
const context=await browser.newContext({viewport:{width,height:appHeight},deviceScaleFactor:scale,locale:'en-US',timezoneId:'UTC'})
const page=await context.newPage()
const tab=t=>page.getByRole('navigation').getByRole('button',{name:t,exact:true}).click()
const preset=t=>page.getByRole('button',{name:t,exact:true}).click()
const scenes=[
 {at:0,text:'One SNDKc represents eight shares. The frozen Coinbase snapshot supplies the multiplier.',run:async()=>{}},
 {at:6,text:'At a simulated $100 per share, one token is worth $800. Ignoring the share conversion misses 87.50%.',run:()=>preset('Reconcile SNDKc')},
 {at:12,text:'The official NAV is already per token. Both models value one SNDKc at $725.38 in this snapshot.',run:()=>page.getByLabel('Price basis').selectOption('TOKEN_NAV')},
 {at:18,text:'PMc has a 1.558821… multiplier. The issuer provides no token NAV, so its dollar value stays unknown.',run:()=>preset('PMc')},
 {at:23,text:'At the same simulated $100 per share, ignoring the PMc multiplier understates the value by 35.85%.',run:()=>page.getByLabel('Price basis').selectOption('SIMULATED_SHARE_PRICE')},
 {at:29,text:'The agent guard checks the official token NAV. Its default drift limit blocks SNDKc in this local replay.',run:async()=>{await preset('SNDKc');await preset('Check SNDKc policy')}},
 {at:35,text:'Raise the drift limit to 70,000 basis points. The frozen SNDKc evidence now passes.',run:()=>page.getByLabel('Max multiplier drift (bps)').fill('70000')},
 {at:40,text:'Cap the position at $10. One CRCLc is worth $48.93 at the frozen NAV, so the guard blocks it.',run:async()=>{await page.getByLabel('Instrument',{exact:true}).selectOption(crcl.contract);await page.getByLabel('Max position (USD)').fill('10')}},
 {at:45,text:'Open the same CRCLc position in reconciliation to check its token NAV.',run:async()=>{await tab('Reconciliation');await page.getByLabel('Price basis').selectOption('TOKEN_NAV')}},
 {at:49,text:'Back in the guard, the $10 cap still blocks CRCLc. JSON and CSV carry the same decision.',run:async()=>{await preset('Check CRCLc policy');await downloadText(page,page.getByRole('button',{name:'Export JSON'}));await downloadText(page,page.getByRole('button',{name:'Export CSV'}))}}
]

const samples=[1,8,14,20,27,31,37,42,46,51]
const label=i=>String(i+1).padStart(2,'0')
const stamp=s=>'00:'+String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0')+'.000'
const cues=scenes.map((s,i)=>({from:s.at,to:scenes[i+1]?.at??duration,sampleAt:samples[i],text:s.text,appFramesChecked:0}))

// The caption artwork is rendered in a separate page at its final aspect ratio.
async function prepareCaptions() {
  const strip=await context.newPage()
  await strip.setViewportSize({width,height:captionHeight})
  const font=readFileSync('web/src/fonts/instrument-sans.woff2').toString('base64')
  await strip.setContent('<!doctype html><meta charset="utf-8"><style>@font-face{font-family:Instrument;src:url(data:font/woff2;base64,'+font+') format("woff2");font-weight:100 900}*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%}body{display:grid;place-items:center;background:#102334;color:#fff}p{margin:0;width:90%;font:600 28px/1.24 Instrument,Arial,sans-serif;text-align:center}</style><p id="caption"></p>')
  await strip.evaluate(()=>document.fonts.load('600 28px Instrument'))
  const concat=['ffconcat version 1.0']
  for(const [i,cue] of cues.entries()) {
    const ink=await strip.locator('#caption').evaluate((p,text)=>{
      p.textContent=text
      const range=document.createRange();range.selectNodeContents(p)
      const r=range.getBoundingClientRect()
      if(r.left<16||r.top<5||r.right>innerWidth-16||r.bottom>innerHeight-5)throw Error('Caption text clipped: '+text)
      return {left:r.left,top:r.top,right:r.right,bottom:r.bottom}
    },cue.text)
    cue.captionInkPx={left:Math.floor(ink.left*scale),right:Math.ceil(ink.right*scale),
      top:screenRows+Math.floor(ink.top*scale),bottom:screenRows+Math.ceil(ink.bottom*scale)}
    const image=await strip.screenshot({type:'png',scale:'device'})
    if(image.readUInt32BE(16)!==videoWidth||image.readUInt32BE(20)!==captionRows)throw Error('Unexpected caption image size')
    const name='caption-'+label(i)+'.png'
    writeFileSync(join(temp,name),image)
    concat.push("file '"+name+"'",'duration '+(cue.to-cue.from))
  }
  concat.push("file 'caption-"+label(cues.length-1)+".png'")
  writeFileSync(join(temp,'captions.ffconcat'),concat.join('\n')+'\n')
  await strip.close()
}

// Frame the section under discussion using ordinary document scrolling. Keep the
// complete action, valuation explanation and NAV note in the captured viewport.
async function measureApp(reframe) {
  return page.evaluate(({reframe,scale})=>{
    const result=document.querySelector('#reconciled-value')
    const policy=document.querySelector('#policy-decision')
    const selectors=result?{title:'.result h2',values:'.comparison',explanation:'.result p.hint',policyButton:'.policy-link',navNote:'.guard-basis'}:
      policy?{verdict:'.verdict-word',reasons:'.reason-list',exports:'.verdict .actions',positionCap:'.controls label:nth-of-type(4) input'}:
      {shares:'.unit-equation',scenario:'.case-prices',reconcile:'.focus button.primary'}
    selectors.brand='.brand .mark'
    const nodes=Object.entries(selectors).map(([name,selector])=>{
      const el=document.querySelector(selector)
      if(!el)throw Error('Recording target missing: '+name)
      return [name,el]
    })
    if(reframe) {
      window.scrollTo(0,0)
      // If the next section begins at the picture edge, adjust within the
      // header's plain top padding. Keep complete text lines at both edges.
      const intervals=[]
      const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT)
      for(let n=walker.nextNode();n;n=walker.nextNode()) {
        if(!n.textContent.trim()||n.parentElement.closest('script,style,option,.sr-only'))continue
        const range=document.createRange();range.selectNodeContents(n)
        for(const r of range.getClientRects())if(r.height && r.bottom>=innerHeight-2 && r.top<=innerHeight+18)intervals.push(r)
      }
      for(const el of document.querySelectorAll('button,input,select')) {
        const r=el.getBoundingClientRect()
        if(r.height && r.bottom>=innerHeight-2 && r.top<=innerHeight+18)intervals.push(r)
      }
      const maxTrim=Math.min(16,Math.floor(document.querySelector('.brand .mark').getBoundingClientRect().top)-3)
      let trim=0
      while(trim<=maxTrim && intervals.some(r=>innerHeight+trim>r.top-2 && innerHeight+trim<r.bottom+2))trim++
      if(trim>maxTrim)throw Error('Could not frame both picture edges without clipping text')
      window.scrollTo(0,trim)
    }
    const bounds={}
    for(const [name,node] of nodes) {
      const r=node.getBoundingClientRect()
      if(r.width<=0||r.height<=0||r.left<0||r.right>innerWidth||r.top<0||r.bottom>innerHeight)throw Error('Recording target clipped: '+name)
      bounds[name]={top:Math.floor(r.top*scale),bottom:Math.ceil(r.bottom*scale)}
    }
    return {width:innerWidth,height:innerHeight,bounds}
  },{reframe,scale})
}

let encoder, complete=false
try {
  await page.goto(url);await page.getByRole('heading',{name:'Risk radar',exact:true}).waitFor()
  await page.evaluate(()=>document.fonts.ready)
  await context.setOffline(true)
  await prepareCaptions()
  await page.bringToFront()
  const filters='[0:v]scale=iw:ih:in_range=full:out_range=tv,format=yuv420p,setsar=1[screen];'+
    '[1:v]fps='+fps+',scale=iw:ih:out_range=tv,format=yuv420p,setsar=1[caption];'+
    '[screen][caption]vstack=inputs=2:shortest=1[film]'
  encoder=spawn('ffmpeg',['-nostdin','-loglevel','error','-y','-f','image2pipe','-framerate',String(fps),'-vcodec','mjpeg','-i','pipe:0',
    '-f','concat','-safe','0','-i',join(temp,'captions.ffconcat'),'-filter_complex',filters,'-map','[film]','-an',
    '-c:v','libx264','-preset','veryfast','-crf','16','-pix_fmt','yuv420p','-r','24','-t',String(duration),'-movflags','+faststart',join(temp,'demo.mp4')],
    {stdio:['pipe','ignore','inherit']})
  const done=once(encoder,'exit')
  let scene=-1
  const started=performance.now()
  for(let frame=0;frame<duration*fps;frame++) {
    const changed=scene+1<scenes.length && frame===scenes[scene+1].at*fps
    if(changed)await scenes[++scene].run()
    const {bounds,...viewport}=await measureApp(changed), cue=cues[scene]
    if(viewport.width!==width||viewport.height!==appHeight)throw Error('Unexpected app viewport')
    // Let Chromium finish painting all compositor layers before taking a frame.
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
    const bytes=await page.screenshot({type:'jpeg',quality:92,scale:'device',caret:'initial'})
    cue.appFramesChecked++
    const clear=screenRows-Math.max(...Object.values(bounds).map(r=>r.bottom))
    cue.minTargetClearancePx=Math.min(cue.minTargetClearancePx??Infinity,clear)
    if(frame===cue.sampleAt*fps) {
      cue.appTargetBoundsPx=bounds
      writeFileSync(join(temp,'screen-'+label(scene)+'.jpg'),bytes)
    }
    if(!encoder.stdin.write(bytes))await once(encoder.stdin,'drain')
    await sleep(Math.max(0,started+(frame+1)*1000/fps-performance.now()))
  }
  encoder.stdin.end()
  const [code]=await done
  if(code!==0)throw Error('FFmpeg encoding failed')
  const info=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,width,height,pix_fmt,avg_frame_rate,nb_frames:format=duration,size','-of','json',join(temp,'demo.mp4')],{encoding:'utf8'}))
  const stream=info.streams[0]
  if(stream.codec_name!=='h264'||stream.width!==1920||stream.height!==1080||stream.avg_frame_rate!=='24/1'||Number(stream.nb_frames)!==duration*24||Number(info.format.duration)!==duration)throw Error('Unexpected final media: '+JSON.stringify(info))

  // Build the independent visual reference directly from the two input sources.
  const sheet=join(temp,'reference.png')
  execFileSync('ffmpeg',['-v','error','-y','-framerate','1','-start_number','1','-i',join(temp,'screen-%02d.jpg'),
    '-framerate','1','-start_number','1','-i',join(temp,'caption-%02d.png'),'-filter_complex',
    '[0:v]scale=640:320:flags=area,format=rgb24[a];[1:v]scale=640:40:flags=area,format=rgb24[b];[a][b]vstack=2,tile=2x5[ref]',
    '-map','[ref]','-frames:v','1',sheet])
  const vtt='WEBVTT\n\n'+cues.map(c=>stamp(c.from)+' --> '+stamp(c.to)+'\n'+c.text).join('\n\n')+'\n'
  writeFileSync(join(temp,'captions.vtt'),vtt)
  const data={source:'Headless Chromium reading the production terminal, offline after initial load',browser:browser.version(),
    captureFps:fps,burnedInEnglishCues:cues.length,video:info,layout:{composition:'FFmpeg vstack of separate browser and caption inputs',
    screenHeightPx:screenRows,captionHeightPx:captionRows,widthPx:videoWidth,referenceColumns:2,referenceRows:5},cues}
  writeFileSync(join(temp,'geometry.json'),JSON.stringify(data,null,2)+'\n')
  data.decodedLayoutCheck=JSON.parse(execFileSync('python3',['scripts/check-demo.py',join(temp,'demo.mp4'),sheet,join(temp,'geometry.json'),join(temp,'captions.vtt'),'--keyframes',join(temp,'reported-frames.png')],{encoding:'utf8'}))
  writeFileSync(join(temp,'geometry.json'),JSON.stringify(data,null,2)+'\n')
  for(const [part,target] of [['demo.mp4','docs/demo_b20_sentinel_1080p.mp4'],['captions.vtt','docs/demo_captions.vtt'],
    ['reference.png','verification/demo-layout-reference.png'],['reported-frames.png','verification/demo-08-27-46.png'],['geometry.json','verification/video.json']])renameSync(join(temp,part),target)
  complete=true
  console.log(JSON.stringify(data.decodedLayoutCheck))
} finally {
  if(encoder && encoder.exitCode===null)encoder.kill()
  await close()
  if(complete)rmSync(temp,{recursive:true,force:true})
  else console.error('Recording diagnostics retained in '+temp)
}
