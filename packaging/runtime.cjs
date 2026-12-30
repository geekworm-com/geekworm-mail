// Shared by the installer probe and the bundled program. Keep compatible with older Node parsers.
function inspectMailRuntime(target) {
  const info = { installed: true, path: process.execPath, version: process.versions.node,
    architecture: process.arch, sqlite: false, fts5: false }
  const supported = target === 'macos'
    ? process.platform === 'darwin' && ['arm64', 'x64'].includes(info.architecture)
    : process.platform === 'win32' && info.architecture === 'x64'
  if (!supported) return {code:'NODE_ARCH',node:info}
  return inspectNodeFeatures(info)
}

// The host-specific gate above runs before any SQLite module is loaded.
function inspectNodeFeatures(info) {
  const [major,minor,patch] = info.version.split('.').map(Number)
  if (!(major>22 || (major===22 && (minor>23 || (minor===23 && patch>=4))))) return {code:'NODE_VERSION',node:info}
  let db, failure='SQLITE_MISSING'
  try {
    db = new (require('node:sqlite').DatabaseSync)(':memory:', {timeout:5000})
    info.sqlite = true
    failure='SQLITE_FEATURES'
    info.sqliteVersion = db.prepare('SELECT sqlite_version() AS v').get().v
    db.exec('BEGIN')
    if (db.isTransaction !== true || typeof db.function !== 'function' ||
        db.prepare('PRAGMA busy_timeout').get().timeout !== 5000) return {code:failure,node:info}
    db.exec('ROLLBACK')
    failure='FTS5_MISSING'
    db.exec('CREATE VIRTUAL TABLE probe USING fts5(body,tokenize=trigram)')
    info.fts5 = true
  } catch {
    return {code:failure,node:info}
  } finally { if(db) db.close() }
  return {code:'OK',node:info}
}
