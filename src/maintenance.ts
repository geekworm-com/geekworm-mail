import {
  existsSync,
  lstatSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  accessSync,
  constants,
} from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { Store } from './store'
import { address, MailError } from './model'
import { attachmentCache, protectPreview, unprotectPreview } from '@platform/local'
import { dataRoot } from './local'
import { customRoot } from './directory'
import { connection } from './imap'
import { find, hash } from './media'
import { loadConfig } from './config'
import { accounts } from './accounts'
import { check, explain } from './setup'
import { status } from './sync'
declare const VERSION: string

export async function doctor(args: string[]) {
  if (args.length && args.join(' ') !== '--online') throw new MailError('INVALID_INPUT')
  const checks: Record<string, unknown> = {
    node: process.version,
    platform: process.platform,
    version: VERSION,
  }
  let complete = true
  function failure(k: string, e: unknown) {
    const code = e instanceof MailError ? e.message : 'LOCAL_OPERATION_FAILED'
    checks[k] = { code, hint: explain(code) }
    complete = false
  }
  try {
    accessSync(dataRoot(), constants.R_OK | constants.W_OK)
    checks.directory = 'OK'
  } catch (e) {
    failure('directory', e)
  }
  let s: Store | undefined
  try {
    s = new Store()
    const row = s.db
      .prepare("SELECT sqlite_version() version,sqlite_compileoption_used('ENABLE_FTS5') fts5")
      .get()
    if (s.db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok')
      throw new MailError('DATABASE_ERROR')
    checks.database = row
  } catch (e) {
    failure('database', e)
  }
  try {
    loadConfig()
    const list = accounts({}).accounts
    checks.accounts = list
    if (!list.some((x) => x.enabled) || list.some((x) => x.enabled && !x.passwordConfigured))
      complete = false
    if (s) checks.sync = s.accounts().map((x) => status(s!.account(x.address)))
    if (args.length) {
      const result = await check()
      checks.online = result
      if (!result.complete) complete = false
    }
  } catch (e) {
    failure('configuration', e)
  } finally {
    s?.close()
  }
  return { complete, checks }
}
type Item = {
  owner: string
  active: number
  address: string
  folder: string
  uid: number
  validity: number
  part: string
  deleted: number
  record: string
  name: string
  size: number | null
}
function inventory(s: Store) {
  const files = new Map<string, Item[]>()
  for (const row of s.db
    .prepare(
      `SELECT a.id owner,a.active,a.address,m.folder,m.uid,m.uid_validity validity,m.deleted_at IS NOT NULL deleted,
 m.record_id record,t.sha256 name,t.part,t.size FROM messages m JOIN accounts a ON a.id=m.account_id
 LEFT JOIN attachments t ON t.message_row=m.id ORDER BY m.id,t.id`,
    )
    .iterate()) {
    const item = row as unknown as Item
    if (item.name && /^[a-f0-9]{64}$/.test(item.name)) {
      const group = files.get(item.name) ?? []
      group.push(item)
      files.set(item.name, group)
    }
    if (/^[a-f0-9-]{36}$/.test(item.record)) {
      const name = item.record + '.eml'
      files.set(name, [{ ...item, part: 'eml', name }])
    }
  }
  return files
}
function pathOf(name: string) {
  const root = customRoot && name.endsWith('.eml') ? join(customRoot, 'eml') : attachmentCache()
  if (!lstatSync(root).isDirectory()) throw new MailError('INVALID_CACHE')
  return join(root, name)
}
function fingerprint(name: string) {
  const f = lstatSync(pathOf(name), { throwIfNoEntry: false })
  return f?.isFile() && f.nlink === 1 ? { size: f.size, mtime: f.mtimeMs, ino: f.ino } : undefined
}
async function recoverable(c: ReturnType<typeof connection>, item: Item) {
  const obj = await c.fetchOne(
    String(item.uid),
    { uid: true, flags: true, size: true, bodyStructure: true },
    { uid: true },
  )
  if (!obj || obj.uid !== item.uid || !obj.flags || obj.flags.has('\\Deleted')) return false
  if (item.part === 'eml') return obj.size === fingerprint(item.name)?.size
  const part = obj.bodyStructure && find(obj.bodyStructure, item.part)
  return !!part && part.size === item.size
}
const planSchema = z.object({
  action: z.enum(['clean-attachments', 'clean-eml']),
  email: address.optional(),
  before: z.number(),
  expires: z.number(),
  id: z.string().uuid(),
  version: z.string(),
  entries: z.array(
    z.object({ name: z.string().regex(/^(?:[a-f0-9]{64}|[a-f0-9-]{36}\.eml)$/), stamp: z.string() }),
  ),
})
function candidates(s: Store, plan: z.output<typeof planSchema>) {
  const entries = []
  let bytes = 0,
    skipped = 0
  for (const [name, items] of inventory(s)) {
    if (name.endsWith('.eml') !== (plan.action === 'clean-eml')) continue
    const f = fingerprint(name)
    if (!f || f.mtime > plan.before || (plan.email && !items.some((x) => x.address === plan.email)))
      continue
    if (items.some((x) => !x.active || x.deleted || (plan.email && x.address !== plan.email))) {
      skipped++
      continue
    }
    entries.push({ name, stamp: JSON.stringify([f, items]) })
    bytes += f.size
  }
  return { entries, bytes, skipped }
}
async function clean(s: Store, action: string, args: string[]) {
  const submit = args[0] === '--submit'
  const id = submit ? z.string().uuid().parse(args[1]) : randomUUID()
  const path = join(dataRoot(), 'tmp', 'clean-' + id)
  if (!submit) {
    let email,
      before = Date.now()
    while (args.length) {
      const key = args.shift(),
        v = args.shift()
      if (key === '--account') email = s.account(address.parse(v)).address
      else if (key === '--older-than' && v && /^\d{1,5}d$/.test(v))
        before -= Number(v.slice(0, -1)) * 86400000
      else throw new MailError('INVALID_INPUT')
    }
    const plan = planSchema.parse({
      id,
      version: VERSION,
      action,
      email,
      before,
      expires: Date.now() + 900000,
      entries: [],
    })
    const { entries, bytes, skipped } = candidates(s, plan)
    writeFileSync(path, protectPreview(Buffer.from(JSON.stringify({ ...plan, entries }))), {
      flag: 'wx',
    })
    return {
      mode: 'preview',
      action,
      account: email,
      previewId: id,
      expires: plan.expires,
      count: entries.length,
      estimatedBytes: bytes,
      skipped,
      reason: 'shared, inactive or deleted',
      requiresOnlineCheck: true,
    }
  }
  if (args.length !== 3 || args[2] !== '--confirmed')
    throw new MailError('EXPLICIT_CONFIRMATION_REQUIRED')
  if (!existsSync(path)) throw new MailError('PREVIEW_EXPIRED_OR_USED')
  const plan = planSchema.parse(JSON.parse(unprotectPreview(readFileSync(path)).toString()))
  if (plan.action !== action || plan.id !== id || plan.expires <= Date.now() || plan.version !== VERSION)
    throw new MailError('INVALID_PREVIEW')
  unlinkSync(path)
  const files = inventory(s)
  const groups = new Map<string, Map<string, Item[]>>()
  const verified = new Map<string, number>()
  for (const entry of plan.entries) {
    const items = files.get(entry.name)
    if (!items || JSON.stringify([fingerprint(entry.name), items]) !== entry.stamp) continue
    for (const item of items) {
      const folders = groups.get(item.address) ?? new Map<string, Item[]>()
      groups.set(item.address, folders)
      const batch = folders.get(item.folder) ?? []
      batch.push(item)
      folders.set(item.folder, batch)
    }
  }
  for (const [email, folders] of groups) {
    if (plan.expires <= Date.now()) break
    let c: ReturnType<typeof connection> | undefined
    try {
      const account = s.account(email)
      c = connection(account)
      await c.connect()
      for (const [folder, batch] of folders) {
        if (plan.expires <= Date.now()) break
        const box = await c.mailboxOpen(folder, { readOnly: true })
        if (!box.readOnly || box.path !== folder) continue
        for (const item of batch) {
          if (plan.expires <= Date.now()) break
          if (
            item.owner === account.id &&
            Number(box.uidValidity) === item.validity &&
            (await recoverable(c, item))
          )
            verified.set(item.name, (verified.get(item.name) ?? 0) + 1)
        }
      }
    } catch {
      // Any file with an unverified reference stays on disk.
    } finally {
      c?.close()
    }
  }
  return s.write(() => {
    const current = new Map(candidates(s, plan).entries.map((x) => [x.name, x.stamp]))
    let deleted = 0,
      freedBytes = 0
    const skipped = []
    for (const { name, stamp } of plan.entries) {
      if (
        current.get(name) !== stamp ||
        !verified.has(name) ||
        verified.get(name) !== files.get(name)?.length ||
        plan.expires <= Date.now()
      ) {
        skipped.push({ name, reason: 'CHANGED_OR_UNVERIFIED' })
        continue
      }
      try {
        const size = fingerprint(name)!.size
        unlinkSync(pathOf(name))
        freedBytes += size
        deleted++
        s.db.prepare('UPDATE attachments SET cache_path=NULL WHERE sha256=?').run(name)
      } catch {
        skipped.push({ name, reason: 'CLEAN_FAILED' })
      }
    }
    return { action, deleted, freedBytes, skipped, complete: !skipped.length }
  })
}
export async function cache(args: string[]) {
  const [action, ...rest] = args
  const s = new Store()
  try {
    if (action === 'clean-attachments' || action === 'clean-eml') return await clean(s, action, rest)
    if (rest.length) throw new MailError('INVALID_INPUT')
    if (action === 'rebuild-index') {
      s.repairIndex()
      return { rebuilt: true }
    }
    if (!['status', 'usage', 'verify'].includes(action)) throw new MailError('INVALID_INPUT')
    const issues: string[] = []
    const verify = action === 'verify'
    if (verify) {
      if (s.db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok')
        issues.push('DATABASE_ERROR')
      try {
        if (
          s.db
            .prepare(
              'SELECT 1 FROM messages m LEFT JOIN search_index i ON m.id=i.rowid WHERE i.rowid IS NULL OR m.body<>i.body OR m.subject<>i.subject LIMIT 1',
            )
            .get()
        )
          issues.push('INDEX_MISMATCH')
      } catch {
        issues.push('INDEX_ERROR')
      }
    }
    let attachmentBytes = 0,
      emlBytes = 0
    const byAccount = new Map<string, number>()
    for (const [name, items] of inventory(s)) {
      const f = fingerprint(name)
      if (!f) continue
      if (name.endsWith('.eml')) emlBytes += f.size
      else {
        attachmentBytes += f.size
        if (verify && (await hash(pathOf(name))) !== name) issues.push('HASH_MISMATCH:' + name)
      }
      for (const item of items) {
        const email = item.address.split(':').at(-1)!
        byAccount.set(email, (byAccount.get(email) ?? 0) + f.size)
      }
    }
    if (verify)
      for (const row of s.db
        .prepare('SELECT DISTINCT sha256,cache_path FROM attachments WHERE cache_path IS NOT NULL')
        .iterate()) {
        const name = String(row.sha256)
        if (!/^[0-9a-f]{64}$/.test(name) || pathOf(name) !== row.cache_path || !fingerprint(name))
          issues.push('INVALID_ATTACHMENT_PATH')
      }
    const databaseBytes = ['', '-wal', '-shm'].reduce(
      (n, ext) =>
        n + (lstatSync(join(dataRoot(), 'mail.sqlite' + ext), { throwIfNoEntry: false })?.size ?? 0),
      0,
    )
    return {
      ...s.db
        .prepare(
          "SELECT (SELECT count(*) FROM accounts WHERE address NOT LIKE 'archived:%') accounts,count(*) messages FROM messages",
        )
        .get(),
      databaseBytes,
      attachmentBytes,
      emlBytes,
      totalBytes: databaseBytes + attachmentBytes + emlBytes,
      logicalBytes: Object.fromEntries(byAccount),
      issues,
      complete: !issues.length,
    }
  } finally {
    s.close()
  }
}
