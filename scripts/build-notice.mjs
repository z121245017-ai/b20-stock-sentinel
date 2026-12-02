import {readFileSync,writeFileSync,copyFileSync} from 'node:fs'
import {join} from 'node:path'
const txt=p=>readFileSync(p,'utf8')
const names=['react','react-dom','scheduler','vite','rolldown']
const notices=[txt('NOTICE'),txt('LICENSE'),...names.map(n=>n+' '+JSON.parse(txt('node_modules/'+n+'/package.json')).version+'\n'+txt('node_modules/'+n+(n==='vite'?'/LICENSE.md':'/LICENSE'))),
  ...['instrument-sans','ibm-plex-mono'].map(n=>n+'\n'+txt('web/src/fonts/'+n+'-LICENSE.txt'))].join('\n\n')
writeFileSync('dist/THIRD_PARTY_LICENSES.txt',notices)
copyFileSync('NOTICE','dist/NOTICE');copyFileSync('LICENSE','dist/LICENSE')
const local=p=>txt(join('dist',p))
let html=txt('dist/index.html').replace(/<script\b[^>]*\bsrc="([^"]+)"[^>]*><\/script>/g,(_,p)=>'<script type="module">'+local(p).replace(/<\/script/gi,'<\\/script')+'</script>')
html=html.replace(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g,(_,p)=>'<style>'+local(p)+'</style>')
html=html.replace('</body>',()=>'<template id="third-party-notices">'+notices.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')+'</template></body>')
writeFileSync('dist/offline.html',html)
console.log('Built self-contained dist/offline.html and bundled notices.')
