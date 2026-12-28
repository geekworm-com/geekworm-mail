const {mkdirSync,writeFileSync}=require('node:fs')
const {execFileSync}=require('node:child_process')
const runtime='node_modules/node-win-x64/bin/node.exe'
const version=process.argv[2]||'0.0.0-p0.2'
if(!/^0\.0\.0-p0\.\d+$/.test(version)) throw Error('P0 version only')
for(const dir of ['build','dist']) mkdirSync(dir,{recursive:true})
require('esbuild').buildSync({entryPoints:['main.ts'],outfile:'build/main.cjs',bundle:true,platform:'node',target:'node26',define:{VERSION:JSON.stringify(version)}})
writeFileSync('build/sea.json',JSON.stringify({main:'build/main.cjs',output:'dist/geekworm-mail.exe',disableExperimentalSEAWarning:true}))
execFileSync(runtime,['--build-sea=build/sea.json'],{stdio:'inherit'})
