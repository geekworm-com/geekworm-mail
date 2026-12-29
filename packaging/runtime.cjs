// Shared by the installer probe and the bundled program. Keep compatible with older Node parsers.
function inspectMailRuntime() {
  const info = { installed: true, path: process.execPath, version: process.versions.node,
    architecture: process.arch, sqlite: false, fts5: false }
  if (process.platform !== 'win32' || info.architecture !== 'x64') return {code:'NODE_ARCH',node:info}
  if (parseInt(info.version,10)<24) return {code:'NODE_VERSION',node:info}
  let db
  try {
    db = new (require('node:sqlite').DatabaseSync)(':memory:')
    info.sqlite = true
    db.exec('CREATE VIRTUAL TABLE probe USING fts5(body)')
    info.fts5 = true
  } catch {
    return {code:info.sqlite?'FTS5_MISSING':'SQLITE_MISSING',node:info}
  } finally { if(db) db.close() }
  return {code:'OK',node:info}
}
