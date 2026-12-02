import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, copyFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve, join, relative, sep } from 'node:path'
import { createHash } from 'node:crypto'
const root=resolve(import.meta.dirname,'..')
if (existsSync(join(root,'node_modules'))) throw Error('Run this installer in a fresh extraction with no node_modules.')
if (!((process.platform==='darwin'&&process.arch==='arm64')||(process.platform==='linux'&&process.arch==='x64'))) throw Error('Bundled native targets: macOS arm64 and Linux x64. Other platforms can run npm ci online.')
const read=p=>JSON.parse(readFileSync(join(root,p),'utf8')), lock=read('package-lock.json'), paths=read('vendor/index.json')
const work=join(root,'.work')
mkdirSync(work,{recursive:true})
const temp=mkdtempSync(join(work,'npm-'))
try {
  for (const [name,pkg] of Object.entries(lock.packages)) {
    if (!pkg.resolved) continue
    const tar=paths[name]
    if (!tar) { if (!pkg.optional) throw Error('Missing offline package '+name); continue }
    const path=join(root,'vendor',tar), [algo,expected]=pkg.integrity.split('-')
    if (createHash(algo).update(readFileSync(path)).digest('base64')!==expected) throw Error('Invalid tarball '+name)
    pkg.resolved='file:'+relative(temp,path).split(sep).join('/')
  }
  writeFileSync(join(temp,'package-lock.json'),JSON.stringify(lock))
  copyFileSync(join(root,'package.json'),join(temp,'package.json'))
  const result=spawnSync('npm',['ci','--offline','--ignore-scripts','--no-audit','--no-fund','--cache',join(temp,'cache')],{cwd:temp,stdio:'inherit'})
  if (result.status!==0) throw Error('Offline npm ci failed')
  renameSync(join(temp,'node_modules'),join(root,'node_modules'))
} finally { rmSync(temp,{recursive:true,force:true}) }
