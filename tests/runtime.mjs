import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import assert from 'node:assert/strict'
const source = readFileSync('packaging/runtime.cjs','utf8') + '\ninspectMailRuntime()'
for (const [arch,node,code] of [
  ['ia32','24.0.0','NODE_ARCH'], ['x64','22.0.0','NODE_VERSION'],
  ['x64','24.0.0','SQLITE_MISSING'], ['x64','24.0.0','FTS5_MISSING'], ['x64','24.0.0','OK'],
]) {
  const result = runInNewContext(source, {
    process: { platform:'win32', arch, versions:{node} },
    require(name) {
      assert.equal(name,'node:sqlite')
      if (code==='SQLITE_MISSING') throw Error()
      return {DatabaseSync:class {
        exec(sql) { assert.match(sql,/fts5/); if(code==='FTS5_MISSING') throw Error() }
        close() {}
      }}
    }
  })
  assert.equal(result.code,code)
}
console.log('PASS Node version, architecture, SQLite and FTS5 detection')
