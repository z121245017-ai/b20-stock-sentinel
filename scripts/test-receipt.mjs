import {spawnSync} from 'node:child_process'
import {relative,join} from 'node:path'
import {mkdtempSync,mkdirSync,readFileSync,rmSync} from 'node:fs'
mkdirSync('.work',{recursive:true})
const temp=mkdtempSync('.work/vitest-'), resultFile=join(temp,'output.json')
const bin=process.platform==='win32'?'node_modules/.bin/vitest.cmd':'node_modules/.bin/vitest'
const r=spawnSync(bin,['run','--config','vitest.config.ts','--reporter=json','--outputFile',resultFile],{encoding:'utf8',maxBuffer:12*1024*1024,env:{...process.env,NO_COLOR:'1'}})
if(r.status!==0){process.stderr.write(r.stderr||r.stdout);process.exit(r.status??1)}
const j=JSON.parse(readFileSync(resultFile,'utf8'));rmSync(temp,{recursive:true,force:true})
const result={observedAt:new Date().toISOString(),node:process.version,command:'vitest run --config vitest.config.ts --reporter=json',passed:j.numPassedTests,failed:j.numFailedTests,skipped:j.numPendingTests,
 files:j.testResults.map(s=>({file:relative(process.cwd(),s.name),tests:s.assertionResults.map(t=>({name:t.fullName??t.title,status:t.status}))}))}
if(result.failed||result.skipped||!result.passed)throw Error('Incomplete test receipt')
process.stdout.write(JSON.stringify(result,null,2)+'\n')
