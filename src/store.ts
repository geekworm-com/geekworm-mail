import { search, searchSchema } from './query'
import { state, acquire, State, Flags } from './progress'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { lstatSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { dataRoot } from './local'
import { address, configuration, MailError, mailKey, message, Config } from './model'

// Sender-declared importance, independent of IMAP flags and local triage.
function priority(headers: string) {
  const raw = headers.split(/\r?\n\r?\n/, 1)[0].replace(/\r?\n[ \t]+/g, ' ')
  const standard = /^importance:[ \t]*(high|normal|low)[ \t]*\r?$/im.exec(raw)
  if (standard) return standard[1].toLowerCase()
  const p = /^priority:[ \t]*(urgent|normal|non-urgent)[ \t]*\r?$/im.exec(raw)?.[1].toLowerCase()
  if (p) return p === 'urgent' ? 'high' : p === 'non-urgent' ? 'low' : 'normal'
  const x = /^x-priority:[ \t]*([1-5])(?:[ \t]*\([^\r\n]*\))?[ \t]*\r?$/im.exec(raw)
  if (x) return Number(x[1]) < 3 ? 'high' : x[1] === '3' ? 'normal' : 'low'
  return /^x-msmail-priority:[ \t]*(high|normal|low)[ \t]*\r?$/im.exec(raw)?.[1].toLowerCase() ?? null
}

// Compatible with v1 writers after rollback. Only old writers leave the empty
// sentinel. NULL means the message has no recognized priority.
const addPriority = `ALTER TABLE messages ADD COLUMN priority TEXT DEFAULT '';
CREATE INDEX pending_priority ON messages(id) WHERE priority='';`
const addPreview = 'ALTER TABLE messages ADD COLUMN body_preview TEXT;'
const createIndex = "CREATE VIRTUAL TABLE search_index USING fts5(subject,body,tokenize='trigram');"
const schema = `
CREATE TABLE accounts(
  id TEXT PRIMARY KEY, db_id TEXT NOT NULL, address TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL, active INTEGER NOT NULL, is_default INTEGER NOT NULL,
  settings TEXT NOT NULL, sync_state TEXT NOT NULL DEFAULT '{}', list_state TEXT NOT NULL DEFAULT '{}'
) STRICT;
CREATE UNIQUE INDEX one_default ON accounts(is_default) WHERE is_default=1;
CREATE TABLE messages(
  id INTEGER PRIMARY KEY, record_id TEXT NOT NULL UNIQUE, account_id TEXT NOT NULL REFERENCES accounts(id),
  folder TEXT NOT NULL, uid_validity INTEGER NOT NULL, uid INTEGER NOT NULL,
  mail_key TEXT NOT NULL, message_id TEXT NOT NULL, in_reply_to TEXT NOT NULL, refs TEXT NOT NULL,
  from_addr TEXT NOT NULL, sender TEXT NOT NULL, to_addr TEXT NOT NULL, cc TEXT NOT NULL,
  reply_to TEXT NOT NULL, subject TEXT NOT NULL, sent_at TEXT, received_at TEXT NOT NULL,
  body TEXT NOT NULL, html TEXT NOT NULL, headers TEXT NOT NULL,
  seen INTEGER NOT NULL, flagged INTEGER NOT NULL, deleted_at TEXT, synced_at TEXT NOT NULL,
  UNIQUE(account_id,folder,uid_validity,uid)
) STRICT;
CREATE INDEX account_time ON messages(account_id,received_at DESC,id DESC);
CREATE INDEX mid ON messages(message_id);
CREATE INDEX candidate ON messages(mail_key);
CREATE TABLE attachments(
  id INTEGER PRIMARY KEY, message_row INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  part TEXT NOT NULL, name TEXT NOT NULL, size INTEGER, mime TEXT NOT NULL, cid TEXT,
  sha256 TEXT, cache_path TEXT, UNIQUE(message_row,part)
) STRICT;
${createIndex}
${addPriority}
${addPreview}
PRAGMA user_version=1;`

export type Account = {
  id: string
  db_id: string
  address: string
  settings: string
  is_default: number
  list_state: string
  sync_state: string
}
function accountBy(db: DatabaseSync, email?: string): Account {
  const rows = db
    .prepare('SELECT * FROM accounts WHERE active=1 ORDER BY is_default DESC')
    .all() as Account[]
  if (email) {
    const selected = rows.find((a) => a.address === address.parse(email))
    if (!selected) throw new MailError('ACCOUNT_NOT_CONFIGURED')
    return selected
  }
  if (!rows.length) throw new MailError('NO_ACCOUNTS')
  if (rows.length > 1 && !rows[0].is_default) throw new MailError('SELECT_ACCOUNT')
  return rows[0]
}
function ref(a: Account, id: string) {
  return [a.db_id, a.id, id].join('/')
}
// The existing address column is unique. Move an inactive source to a reserved,
// non-email key so its account id, message refs, credentials and cursors stay together.
function archiveKey(email: string, imap: Config['imap']) {
  return ['archived', imap.host.toLowerCase(), imap.port, imap.security ?? 'ssl', email].join(':')
}
export function sameSource(account: Account, cfg: Config) {
  return (
    archiveKey(account.address, JSON.parse(account.settings).imap) === archiveKey(cfg.address, cfg.imap)
  )
}
// SQLite can create -wal and -shm even with SQLITE_OPEN_READONLY. Only use
// immutable access for a checkpointed file. Discard the result on any race
// with a writer. Active WAL readers use SQLite's normal snapshot and locks.
function readTarget(path: string) {
  const stat = (suffix: string) => lstatSync(path + suffix, { bigint: true, throwIfNoEntry: false })
  const wal = stat('-wal'),
    shm = stat('-shm')
  if (wal && shm) {
    if (!wal.isFile() || !shm.isFile()) throw new MailError('INVALID_DATA_DIRECTORY')
    return { path }
  }
  if (wal || shm || stat('-journal')) throw new MailError('CACHE_BUSY')
  const before = stat('')
  if (!before) throw new MailError('CACHE_NOT_INITIALIZED')
  return {
    path: pathToFileURL(path).href + '?mode=ro&immutable=1',
    verify: () => {
      const after = stat('')
      if (
        !after ||
        before.ino !== after.ino ||
        before.ctimeNs !== after.ctimeNs ||
        before.mtimeNs !== after.mtimeNs ||
        before.size !== after.size ||
        stat('-wal') ||
        stat('-journal')
      )
        throw new MailError('CACHE_BUSY')
    },
  }
}
export class Store {
  private readonly verifySnapshot?: () => void
  readonly db: DatabaseSync
  get readOnly() {
    return this.readScope !== undefined
  }
  constructor(private readonly readScope?: Config[]) {
    const readOnly = readScope !== undefined
    const path = join(dataRoot(readOnly), 'mail.sqlite')
    const target = readOnly ? readTarget(path) : { path }
    this.verifySnapshot = target.verify
    this.db = new DatabaseSync(target.path, { timeout: 5000, readOnly })
    try {
      this.db.exec('PRAGMA foreign_keys=ON')
      const version = () => this.db.prepare('PRAGMA user_version').get()!.user_version
      if (readOnly) {
        if (version() !== 1) throw new MailError('INCOMPATIBLE_DATABASE')
        this.db.exec('PRAGMA query_only=ON; PRAGMA temp_store=MEMORY; BEGIN')
        return
      }
      if (version() === 0)
        this.write(() => {
          if (version() === 0) this.db.exec(schema)
        })
      if (version() !== 1) throw new MailError('INCOMPATIBLE_DATABASE')
      this.db.exec('PRAGMA journal_mode=WAL')
      this.ensureListFields()
      const missing = () =>
        !this.db.prepare("SELECT 1 FROM pragma_table_info('messages') WHERE name='labels'").get()
      if (missing())
        this.write(() => {
          if (missing()) this.db.exec('ALTER TABLE messages ADD COLUMN labels TEXT')
        })
    } catch (e) {
      this.close()
      throw e
    }
  }
  private ensureListFields() {
    const hasColumn = (name: string) =>
      this.db.prepare("SELECT 1 FROM pragma_table_info('messages') WHERE name=?").get(name)
    // Writers without both fields leave the indexed priority sentinel.
    if (
      hasColumn('body_preview') &&
      !this.db.prepare("SELECT 1 FROM messages WHERE priority='' LIMIT 1").get()
    )
      return
    this.write(() => {
      if (!hasColumn('priority')) this.db.exec(addPriority)
      const first = !hasColumn('body_preview')
      if (first) this.db.exec(addPreview)
      this.db.function('sender_priority', (raw) => priority(String(raw)))
      this.db.exec(
        'UPDATE messages SET priority=sender_priority(headers),body_preview=substr(body,1,240)' +
          (first ? '' : " WHERE priority=''"),
      )
    })
  }
  close() {
    this.db.close()
    this.verifySnapshot?.()
  }
  write<T>(action: () => T) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = action()
      this.db.exec('COMMIT')
      return result
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  // Recreate only the derived index. Failed repairs roll back with the enclosing transaction.
  repairIndex() {
    const replace = () => {
      this.db.exec('DROP TABLE IF EXISTS search_index')
      this.db.exec(createIndex)
      this.db.exec('INSERT INTO search_index(rowid,subject,body) SELECT id,subject,body FROM messages')
    }
    if (this.db.isTransaction) replace()
    else this.write(replace)
  }
  // Management only. All mail operations continue to resolve active accounts.
  configured(email: string) {
    return this.db.prepare('SELECT * FROM accounts WHERE address=?').get(address.parse(email)) as
      (Account & { name: string; active: number }) | undefined
  }
  configure(input: unknown, disabled = new Set<string>()) {
    const configs = Array.isArray(input) && !input.length ? [] : configuration.parse(input)
    const apply = () => {
      const database = this.db.prepare('SELECT db_id FROM accounts LIMIT 1').get()?.db_id ?? randomUUID()
      for (const row of this.db.prepare('SELECT sync_state FROM accounts').all()) {
        if ((state(String(row.sync_state)).lease?.expires ?? 0) > Date.now())
          throw new MailError('SYNC_BUSY')
      }
      this.db.exec('UPDATE accounts SET active=0,is_default=0')
      const save = this.db
        .prepare(`INSERT INTO accounts(id,db_id,address,name,active,is_default,settings)
        VALUES(?,?,?,?,?,?,?) ON CONFLICT(address) DO UPDATE SET
        name=excluded.name,active=excluded.active,is_default=excluded.is_default,settings=excluded.settings`)
      for (const { address, name, default: primary, ...settings } of configs) {
        const current = this.configured(address)
        const target = archiveKey(address, settings.imap)
        if (current) {
          const previous = archiveKey(address, JSON.parse(current.settings).imap)
          if (previous !== target) {
            const rename = this.db.prepare('UPDATE accounts SET address=? WHERE address=? AND active=0')
            rename.run(previous, address)
            rename.run(address, target)
          }
        }
        save.run(
          randomUUID(),
          database,
          address,
          name,
          +!disabled.has(address),
          +primary,
          JSON.stringify(settings),
        )
      }
    }
    if (this.db.isTransaction) apply()
    else this.write(apply)
  }
  accounts(): Config[] {
    return this.db
      .prepare('SELECT * FROM accounts WHERE active=1 ORDER BY address')
      .all()
      .map((a) => ({
        ...JSON.parse(String(a.settings)),
        address: a.address,
        name: a.name,
        default: !!a.is_default,
      }))
  }
  account(email?: string) {
    // Resolve the default from today's config, never from a stale DB snapshot.
    if (this.readScope) {
      const scope = this.readScope
      const cfg = email
        ? scope.find((c) => c.address === address.parse(email))
        : scope.length === 1
          ? scope[0]
          : scope.find((c) => c.default)
      if (!cfg)
        throw new MailError(
          email ? 'ACCOUNT_NOT_CONFIGURED' : scope.length ? 'SELECT_ACCOUNT' : 'NO_ACCOUNTS',
        )
      const a = accountBy(this.db, cfg.address)
      if (!sameSource(a, cfg)) throw new MailError('ACCOUNT_NOT_CONFIGURED')
      return a
    }
    return accountBy(this.db, email)
  }
  requireMessageFields() {
    const row = this.db
      .prepare(
        "SELECT count(*) n FROM pragma_table_info('messages') WHERE name IN ('labels','body_preview','priority')",
      )
      .get()
    if (row?.n !== 3) throw new MailError('CACHE_UPGRADE_REQUIRED')
  }
  // Bind replies to the original account even if the default was changed.
  resolve(reference: string, email?: string) {
    const parts = reference.split('/')
    if (parts.length !== 3) throw new MailError('INVALID_REF')
    const [database, owner, id] = parts
    const account = this.db
      .prepare('SELECT * FROM accounts WHERE active=1 AND db_id=? AND id=?')
      .get(database, owner) as Account | undefined
    if (
      !account ||
      (this.readScope &&
        !this.readScope.some((cfg) => cfg.address === account.address && sameSource(account, cfg)))
    )
      throw new MailError('INVALID_REF')
    if (email && account.address !== address.parse(email)) throw new MailError('ACCOUNT_MISMATCH')
    const row = this.db
      .prepare('SELECT * FROM messages WHERE account_id=? AND record_id=?')
      .get(owner, id)
    if (!row) throw new MailError('INVALID_REF')
    return { account, row }
  }
  get(reference: string, email?: string, raw = false) {
    const { account, row } = this.resolve(reference, email)
    const attachments = this.db
      .prepare(
        'SELECT part,name,size,mime,cid,sha256 FROM attachments WHERE message_row=? ORDER BY part',
      )
      .all(row.id)
    return {
      ref: reference,
      account: account.address,
      mailKey: row.mail_key,
      folder: row.folder,
      receivedAt: row.received_at,
      sentAt: row.sent_at,
      sender: row.sender,
      to: row.to_addr,
      cc: row.cc,
      messageId: row.message_id,
      inReplyTo: row.in_reply_to,
      references: row.refs,
      flagged: !!row.flagged,
      labels: JSON.parse(String(row.labels)),
      deletedAt: row.deleted_at,
      stale:
        (state(account.sync_state).folders[String(row.folder)]?.validity ?? row.uid_validity) !==
        row.uid_validity,
      ...(raw ? { headers: row.headers, html: row.html } : {}),
      subject: row.subject,
      priority: row.priority,
      from: row.from_addr,
      replyTo: row.reply_to,
      body: row.body,
      seen: !!row.seen,
      attachments,
    }
  }
  // Limit searches to the current UID generation while retaining old references.
  search(email?: string, query = '', folder?: string, includeDeleted = false) {
    return search(this, searchSchema.parse({ account: email, query, folder, includeDeleted }))
  }
  // One immutable IMAP copy. Subsequent deliveries for the same UID change flags only.
  ingest(email: string, input: unknown) {
    const m = message.parse(input)
    const save = () => {
      const a = this.account(email),
        key = mailKey(m),
        now = new Date().toISOString()
      const old = this.db
        .prepare(
          'SELECT id,record_id,mail_key FROM messages WHERE account_id=? AND folder=? AND uid_validity=? AND uid=?',
        )
        .get(a.id, m.folder, m.uidValidity, m.uid)
      if (old) {
        if (old.mail_key !== key) throw new MailError('UID_CONFLICT')
        this.db
          .prepare(
            'UPDATE messages SET seen=?,flagged=?,labels=?,synced_at=?,deleted_at=NULL WHERE id=?',
          )
          .run(+m.seen, +m.flagged, JSON.stringify(m.labels), now, old.id)
        return ref(a, String(old.record_id))
      }
      const id = randomUUID()
      const row = this.db
        .prepare(
          `INSERT INTO messages(record_id,account_id,folder,uid_validity,uid,mail_key,
        message_id,in_reply_to,refs,from_addr,sender,to_addr,cc,reply_to,subject,sent_at,received_at,
        body,html,headers,priority,seen,flagged,synced_at,body_preview) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,substr(?,1,240))`,
        )
        .run(
          id,
          a.id,
          m.folder,
          m.uidValidity,
          m.uid,
          key,
          m.messageId,
          m.inReplyTo,
          m.references,
          m.from,
          m.sender,
          m.to,
          m.cc,
          m.replyTo,
          m.subject,
          m.sentAt,
          new Date(m.receivedAt).toISOString(),
          m.body,
          m.html,
          m.headers,
          priority(m.headers),
          +m.seen,
          +m.flagged,
          now,
          m.body,
        )
      this.db
        .prepare('INSERT INTO search_index(rowid,subject,body) VALUES(?,?,?)')
        .run(row.lastInsertRowid, m.subject, m.body)
      this.db
        .prepare('UPDATE messages SET labels=? WHERE id=?')
        .run(JSON.stringify(m.labels), row.lastInsertRowid)
      const save = this.db.prepare(
        'INSERT INTO attachments(message_row,part,name,size,mime,cid) VALUES(?,?,?,?,?,?)',
      )
      for (const f of m.attachments) save.run(row.lastInsertRowid, f.part, f.name, f.size, f.mime, f.cid)
      return ref(a, id)
    }
    return this.db.isTransaction ? save() : this.write(save)
  }
  private editState<T>(a: Account, edit: (s: State) => T) {
    return this.write(() => {
      const current = this.account(a.address)
      if (current.id !== a.id || current.settings !== a.settings) throw new MailError('CONFIG_CHANGED')
      const s = state(current.sync_state)
      const result = edit(s)
      this.db.prepare('UPDATE accounts SET sync_state=? WHERE id=?').run(JSON.stringify(s), a.id)
      return result
    })
  }
  claim(a: Account) {
    return this.editState(a, acquire)
  }
  checkpoint<T>(a: Account, token: string, edit: (s: State) => T) {
    return this.editState(a, (s) => {
      if (s.lease?.token !== token) throw new MailError('LEASE_LOST')
      s.lease.expires = Date.now() + 180000
      return edit(s)
    })
  }
  cached(a: Account, folder: string, validity: number) {
    return new Set(
      this.db
        .prepare(
          'SELECT uid FROM messages WHERE account_id=? AND folder=? AND uid_validity=? AND deleted_at IS NULL',
        )
        .all(a.id, folder, validity)
        .map((row) => Number(row.uid)),
    )
  }
  // Retire deleted copies only. Never unlink exported files or shared content here.
  expireDeleted(a: Account, days: number) {
    if (!this.db.isTransaction) throw new MailError('TRANSACTION_REQUIRED')
    const before = new Date(Date.now() - days * 86400000).toISOString()
    this.db
      .prepare(
        'DELETE FROM search_index WHERE rowid IN (SELECT id FROM messages WHERE account_id=? AND deleted_at<?)',
      )
      .run(a.id, before)
    return Number(
      this.db.prepare('DELETE FROM messages WHERE account_id=? AND deleted_at<?').run(a.id, before)
        .changes,
    )
  }
  reconcile(a: Account, folder: string, validity: number, flags: Flags[], missing: number[]) {
    if (!this.db.isTransaction) throw new MailError('TRANSACTION_REQUIRED')
    const now = new Date().toISOString()
    const update = this.db
      .prepare(`UPDATE messages SET seen=?,flagged=?,labels=?,synced_at=?,deleted_at=NULL
      WHERE account_id=? AND folder=? AND uid_validity=? AND uid=? AND (seen<>? OR flagged<>? OR labels IS NOT ? OR deleted_at IS NOT NULL)`)
    let updated = 0,
      deleted = 0
    for (const f of flags)
      updated += Number(
        update.run(
          +f.seen,
          +f.flagged,
          JSON.stringify(f.labels ?? []),
          now,
          a.id,
          folder,
          validity,
          f.uid,
          +f.seen,
          +f.flagged,
          JSON.stringify(f.labels ?? []),
        ).changes,
      )
    const mark = this.db.prepare(
      'UPDATE messages SET deleted_at=? WHERE account_id=? AND folder=? AND uid_validity=? AND uid=? AND deleted_at IS NULL',
    )
    for (const uid of missing) deleted += Number(mark.run(now, a.id, folder, validity, uid).changes)
    return { updated, deleted }
  }
}
