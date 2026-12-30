import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import assert from 'node:assert/strict'
const source = readFileSync('packaging/runtime.cjs','utf8') + '\ninspectMailRuntime()'
for (const [platform,arch] of [['darwin','arm64'],['darwin','x64'],['win32','arm64']]) {
  const result = runInNewContext(source, { process: { platform, arch, versions:{node:'24.0.0'} } })
  assert.equal(result.code,'NODE_ARCH')
}
const macSource = source.replace('inspectMailRuntime()', "inspectMailRuntime('macos')")
for (const [platform, arch] of [['win32','x64'],['darwin','ia32'],['linux','arm64']]) {
  const result = runInNewContext(macSource, { process: { platform, arch, versions:{node:'24.0.0'} } })
  assert.equal(result.code, 'NODE_ARCH')
}
for (const platform of ['darwin', 'win32']) for (const [arch,node,code] of [
  ['ia32','24.0.0','NODE_ARCH'], ['x64','22.0.0','NODE_VERSION'], ['x64','22.23.3','NODE_VERSION'],
  ['x64','22.23.4','OK'], ['x64','22.24.0','OK'], ['x64','23.0.0','SQLITE_FEATURES'],
  ['x64','24.0.0','SQLITE_MISSING'], ['x64','24.0.0','FTS5_MISSING'], ['x64','24.0.0','OK'],
]) {
  const result = runInNewContext(platform === 'darwin' ? macSource : source, {
    process: { platform, arch: platform === 'darwin' && arch === 'x64' ? 'arm64' : arch, versions:{node} },
    require(name) {
      assert.equal(name,'node:sqlite')
      if (code==='SQLITE_MISSING') throw Error()
      return {DatabaseSync:class {
        prepare() { return {get:()=>({v:'3.53.4', timeout:5000})} }
        function() {}
        exec(sql) {
          if (sql==='BEGIN' || sql==='ROLLBACK') { this.isTransaction=sql==='BEGIN' && code!=='SQLITE_FEATURES'; return }
          assert.match(sql,/fts5.*trigram/); if(code==='FTS5_MISSING') throw Error()
        }
        close() {}
      }}
    }
  })
  assert.equal(result.code,code)
}
console.log('PASS Node version, architecture, SQLite and FTS5 detection')
