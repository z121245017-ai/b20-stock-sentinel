import { defineConfig } from 'vite'
import { openFrozen } from './core/source.ts'
import { apiRoute } from './scripts/http.ts'
export default defineConfig({root:'web',base:'./',publicDir:'public',build:{outDir:'../dist',emptyOutDir:true,assetsInlineLimit:80000,chunkSizeWarningLimit:1600,target:'es2023'},
  plugins:[{name:'b20-frozen-catalog',
    resolveId(id) {if(id==='virtual:b20-catalog') return '\0'+id},
    load(id) {if(id==='\0virtual:b20-catalog') return 'export default '+JSON.stringify(openFrozen().catalog)},
    configureServer(server) {server.middlewares.use(apiRoute)}
  }]})
