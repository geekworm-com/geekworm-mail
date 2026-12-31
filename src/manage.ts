import { z } from 'zod'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync, unlinkSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { ListResponse } from 'imapflow'
import { address, MailError } from './model'
import { dataRoot } from './local'
import { protectPreview, unprotectPreview } from '@platform/local'
import { connection, flagsOf } from './imap'
import { state, State } from './progress'
import { Store, Account } from './store'
declare const VERSION: string

const path = z
  .string()
  .min(1)
  .max(512)
  .regex(/^[^\x00-\x1f\x7f*%]+$/)
  .refine((v) => v === v.trim())
const common = {
  account: address.optional(),
  mode: z.enum(['preview', 'submit']).default('preview'),
  previewId: z.string().uuid().optional(),
  confirmed: z.boolean().optional(),
}
const refs = z.array(z.string().max(512)).min(1).max(50).optional()
export const manageSchemas = {
  flags: z
    .object({
      ...common,
      refs,
      folder: path.optional(),
      action: z
        .enum([
          'get',
          'listLabels',
          'markRead',
          'markUnread',
          'star',
          'unstar',
          'addLabel',
          'removeLabel',
        ])
        .optional(),
      label: z
        .string()
        .regex(/^[^\x00-\x20\x7f-\uffff(){%*"\\\]]{1,128}$/)
        .optional(),
    })
    .strict(),
  move: z.object({ ...common, refs, destination: path.optional() }).strict(),
  delete: z.object({ ...common, refs }).strict(),
  folder: z
    .object({
      ...common,
      action: z.enum(['list', 'create', 'rename']).optional(),
      source: path.optional(),
      destination: path.optional(),
    })
    .strict(),
}
type Op = keyof typeof manageSchemas
type Options = Omit<z.output<typeof manageSchemas.folder>, 'action'> & {
  refs?: string[]
  action?: string
  label?: string
  folder?: string
}
const roleNames: Record<string, RegExp> = {
  Trash: /^(trash|deleted (items|messages)|已删除(邮件)?|已刪除|废纸篓|垃圾桶)$/i,
  Sent: /^(sent|sent items|sent messages|sent mail|已发送(邮件)?|已發送|已寄郵件)$/i,
  Drafts: /^(drafts?|草稿箱|草稿)$/i,
  Junk: /^(junk( e-?mail)?|spam|垃圾邮件|垃圾箱)$/i,
  Archive: /^(archive|归档)$/i,
}
export function roleOf(f: ListResponse) {
  if (/^inbox$/i.test(f.path)) return 'Inbox'
  return (
    f.specialUse?.replace(/^\\/, '') || Object.keys(roleNames).find((k) => roleNames[k].test(f.name))
  )
}
export function selectable(f: ListResponse) {
  return f.listed && ![...f.flags].some((flag) => /^\\(noselect|nonexistent)$/i.test(flag))
}
export function special(list: ListResponse[], role: string) {
  const matches = list.filter(
    (f) => selectable(f) && (f.specialUse || f.path === f.name) && roleOf(f) === role,
  )
  const flagged = matches.filter((f) => f.specialUse)
  const candidates = flagged.length ? flagged : matches
  if (candidates.length !== 1) throw new MailError('MISSING_OR_AMBIGUOUS_' + role.toUpperCase())
  return candidates[0].path
}
function copies(s: Store, a: Account, refs: string[]) {
  if (new Set(refs).size !== refs.length) throw new MailError('DUPLICATE_REF')
  return refs.map((ref) => {
    const { row: r } = s.resolve(ref, a.address)
    const folder = String(r.folder),
      validity = Number(r.uid_validity)
    if (r.deleted_at || (state(a.sync_state).folders[folder]?.validity ?? validity) !== validity)
      throw new MailError('STALE_REF')
    return { ref, folder, validity, uid: Number(r.uid), subject: r.subject, from: r.from_addr }
  })
}
type Item = ReturnType<typeof copies>[number]
function relocate(
  s: Store,
  a: Account,
  p: State,
  item: Item,
  to: string,
  validity: number,
  uid: number,
) {
  const old = s.resolve(item.ref, a.address).row
  const record = randomUUID()
  const cols =
    'mail_key,message_id,in_reply_to,refs,from_addr,sender,to_addr,cc,reply_to,subject,sent_at,received_at,body,html,headers,priority,body_preview,seen,flagged,labels'
  const result = s.db
    .prepare(
      'INSERT INTO messages(record_id,account_id,folder,uid_validity,uid,synced_at,' +
        cols +
        ') SELECT ?,account_id,?,?,?,?,' +
        cols +
        ' FROM messages WHERE id=?',
    )
    .run(record, to, validity, uid, new Date().toISOString(), old.id)
  const id = result.lastInsertRowid
  s.db
    .prepare(
      'INSERT INTO search_index(rowid,subject,body) SELECT ?,subject,body FROM messages WHERE id=?',
    )
    .run(id, old.id)
  s.db
    .prepare(
      'INSERT INTO attachments(message_row,part,name,size,mime,cid,sha256,cache_path) SELECT ?,part,name,size,mime,cid,sha256,cache_path FROM attachments WHERE message_row=?',
    )
    .run(id, old.id)
  s.reconcile(a, item.folder, item.validity, [], [item.uid])
  if (p.folders[to]?.validity !== validity) p.folders[to] = { validity, covered: [] }
  return [a.db_id, a.id, record].join('/')
}

function renameCache(s: Store, a: Account, p: State, source: string, to: string) {
  s.db.prepare('UPDATE messages SET folder=? WHERE account_id=? AND folder=?').run(to, a.id, source)
  if (p.folders[source]) p.folders[to] = p.folders[source]
  delete p.folders[source]
  const boundaries = JSON.parse(s.account(a.address).list_state)
  const key = JSON.stringify(source)
  if (boundaries[key]) boundaries[JSON.stringify(to)] = boundaries[key]
  delete boundaries[key]
  for (const b of Object.values(boundaries) as Record<string, unknown>[]) {
    if (Object.hasOwn(b, source))
      Object.defineProperty(b, to, { value: b[source], enumerable: true, configurable: true })
    delete b[source]
  }
  s.db.prepare('UPDATE accounts SET list_state=? WHERE id=?').run(JSON.stringify(boundaries), a.id)
}

export const flagsGetSchema = manageSchemas.flags
  .pick({ account: true, refs: true, folder: true })
  .extend({ action: z.enum(['get', 'listLabels']).default('get') })
  .strict()

export function cachedFlags(s: Store, input: unknown) {
  const o = flagsGetSchema.parse(input)
  if (o.action === 'listLabels') {
    if (o.refs) throw new MailError('INVALID_INPUT')
    const a = s.account(o.account)
    const rows = s.db
      .prepare(
        'SELECT DISTINCT j.value AS label FROM messages m,json_each(m.labels) j WHERE account_id=? AND deleted_at IS NULL AND (? IS NULL OR folder=?) ORDER BY label',
      )
      .all(a.id, o.folder ?? null, o.folder ?? null)
    const unknownLabels = Number(
      s.db
        .prepare(
          'SELECT count(*) n FROM messages WHERE account_id=? AND deleted_at IS NULL AND labels IS NULL AND (? IS NULL OR folder=?)',
        )
        .get(a.id, o.folder ?? null, o.folder ?? null)!.n,
    )
    return {
      account: a.address,
      labels: rows.map((x) => x.label),
      source: 'cache',
      unknownLabels,
      complete: !unknownLabels,
    }
  }
  if (!o.refs || o.folder) throw new MailError('INVALID_INPUT')
  const a = s.resolve(o.refs[0], o.account).account
  const items = copies(s, a, o.refs)
  return {
    account: a.address,
    source: 'cache',
    items: items.map(({ ref }) => {
      const { seen, flagged, labels } = s.get(ref, a.address)
      return { ref, seen, flagged, labels }
    }),
  }
}

const lifetime = 15 * 60 * 1000
export async function manage(s: Store, op: Op, input: unknown) {
  const request: Options = manageSchemas[op].parse(input)
  const submit = request.mode === 'submit'
  const dir = join(dataRoot(), 'tmp')
  const id = request.previewId ?? randomUUID()
  const file = join(dir, 'action-' + id)
  let deadline = 0
  let o = request,
    expected = ''
  if (submit) {
    if (
      !request.previewId ||
      !request.confirmed ||
      Object.keys(request).some((k) => !['mode', 'confirmed', 'previewId'].includes(k))
    )
      throw new MailError('EXPLICIT_CONFIRMATION_REQUIRED')
    let saved
    try {
      saved = JSON.parse(unprotectPreview(readFileSync(file)).toString())
    } catch {
      throw new MailError('PREVIEW_EXPIRED_OR_USED')
    }
    if (saved.op !== op || saved.id !== id || saved.version !== VERSION || saved.expires <= Date.now())
      throw new MailError('INVALID_PREVIEW')
    o = manageSchemas[op].parse(saved.input)
    deadline = saved.expires
    expected = saved.hash
  } else if (request.previewId || request.confirmed !== undefined) throw new MailError('INVALID_INPUT')
  if (op === 'flags' && (o.action === 'listLabels' || o.action === 'get')) {
    if (submit || o.label) throw new MailError('INVALID_INPUT')
    return cachedFlags(s, { action: o.action, account: o.account, refs: o.refs, folder: o.folder })
  }
  if (op === 'flags' && (!o.action || o.folder || o.action.endsWith('Label') !== !!o.label))
    throw new MailError('INVALID_INPUT')
  const action = op === 'flags' ? o.action! : op === 'folder' ? (o.action ?? 'list') : op
  if (
    op === 'folder'
      ? action === 'list'
        ? !!o.source || !!o.destination || submit
        : !o.destination || (action === 'rename') !== !!o.source
      : !o.refs || (op === 'move' && !o.destination)
  )
    throw new MailError('INVALID_INPUT')
  const a = o.refs ? s.resolve(o.refs[0], o.account).account : s.account(o.account)
  const items = copies(s, a, o.refs ?? [])
  const c = connection(a)
  const token = s.claim(a)
  let writing = false
  const results: { ref: string; newRef?: string; labels?: string[] }[] = []
  try {
    await c.connect()
    const list = (await c.list()).filter((f) => f.listed)
    if (action === 'list')
      return {
        account: a.address,
        folders: list.map((f) => ({
          path: f.path,
          role: roleOf(f),
          delimiter: f.delimiter,
          selectable: selectable(f),
        })),
      }
    const destination = action === 'delete' ? special(list, 'Trash') : o.destination!
    const source = o.source
    const target = list.find((f) => f.path === destination)
    if (op === 'folder') {
      if (
        target ||
        /^inbox$/i.test(destination) ||
        state(a.sync_state).folders[destination] ||
        s.db.prepare('SELECT 1 FROM messages WHERE account_id=? AND folder=?').get(a.id, destination)
      )
        throw new MailError('FOLDER_ALREADY_EXISTS_OR_CACHED')
      const original = list.find((f) => f.path === source)
      const delim = original?.delimiter || list[0]?.delimiter
      if (delim) {
        const parts = destination.split(delim)
        if (parts.some((part) => !part.trim())) throw new MailError('INVALID_FOLDER')
        if (parts.length > 1 && !list.some((f) => f.path === parts.slice(0, -1).join(delim)))
          throw new MailError('PARENT_NOT_FOUND')
      }
      if (source) {
        if (!original || roleOf(original)) throw new MailError('PROTECTED_OR_MISSING_FOLDER')
        if (
          delim &&
          (destination.startsWith(source + delim) || list.some((f) => f.path.startsWith(source + delim)))
        )
          throw new MailError('FOLDER_HAS_CHILDREN')
        const cfg = JSON.parse(a.settings)
        if (cfg.include?.includes(source) || cfg.exclude?.includes(source))
          throw new MailError('CONFIGURED_FOLDER')
      }
    } else if (op !== 'flags') {
      if (!c.capabilities.has('MOVE')) throw new MailError('MOVE_UNSUPPORTED')
      if (!target || !selectable(target)) throw new MailError('FOLDER_NOT_FOUND')
      if (items.some((m) => m.folder === destination)) throw new MailError('SAME_FOLDER')
    }
    const plan = {
      account: a.address,
      action,
      label: o.label,
      source,
      destination,
      count: items.length,
      items,
    }
    const hash = createHash('sha256')
      .update(JSON.stringify([a.id, a.settings, plan]))
      .digest('hex')
    if (!submit) {
      for (const name of readdirSync(dir))
        if (/^action-[a-f0-9-]{36}(\.used)?$/.test(name)) {
          try {
            const f = join(dir, name)
            if (Date.now() - statSync(f).mtimeMs > lifetime) unlinkSync(f)
          } catch {}
        }
      const expires = Date.now() + lifetime
      writeFileSync(
        file,
        protectPreview(
          Buffer.from(
            JSON.stringify({
              id,
              op,
              version: VERSION,
              expires,
              input: { ...o, account: a.address },
              hash,
            }),
          ),
        ),
        { flag: 'wx' },
      )
      return { ...plan, mode: 'preview', previewId: id, expires: new Date(expires).toISOString() }
    }
    if (expected !== hash) throw new MailError('PREVIEW_CHANGED')
    s.checkpoint(a, token, () => {})
    if (deadline <= Date.now()) throw new MailError('INVALID_PREVIEW')
    // Retain a one-use marker through expiry even if an old preview file is restored.
    try {
      writeFileSync(file + '.used', '', { flag: 'wx', flush: true })
    } catch {
      throw new MailError('PREVIEW_EXPIRED_OR_USED')
    }
    unlinkSync(file)
    if (op === 'folder') {
      writing = true
      const result = source
        ? await c.mailboxRename(source, destination)
        : await c.mailboxCreate(destination)
      if (!result || ('created' in result && !result.created))
        throw new MailError('FOLDER_RESULT_UNKNOWN')
      if (source) s.checkpoint(a, token, (p) => renameCache(s, a, p, source, destination))
      return { ...plan, complete: true }
    }
    for (const item of items) {
      const box = await c.mailboxOpen(item.folder, { readOnly: false })
      if (box.readOnly || Number(box.uidValidity) !== item.validity)
        throw new MailError('STALE_OR_READONLY')
      if (box.path !== item.folder) throw new MailError('FOLDER_MISMATCH')
      const found = await c.fetchOne(String(item.uid), { uid: true, flags: true }, { uid: true })
      if (!found || found.uid !== item.uid || found.flags?.has('\\Deleted'))
        throw new MailError('STALE_REF')
      s.checkpoint(a, token, () => {})
      writing = true
      if (op === 'flags') {
        const flag = o.label ?? (action === 'star' || action === 'unstar' ? '\\Flagged' : '\\Seen')
        const method = ['markRead', 'star', 'addLabel'].includes(action)
          ? 'messageFlagsAdd'
          : 'messageFlagsRemove'
        const ok = await c[method](String(item.uid), [flag], { uid: true })
        const check = await c.fetchOne(String(item.uid), { flags: true, uid: true }, { uid: true })
        if (!ok || !check || check.uid !== item.uid || !check.flags)
          throw new MailError('FLAGS_UNVERIFIED')
        const flags = flagsOf(check)
        s.checkpoint(a, token, () => s.reconcile(a, item.folder, item.validity, [flags], []))
        writing = false
        if (
          [...check.flags].some((x) => x.toLowerCase() === flag.toLowerCase()) !==
          (method === 'messageFlagsAdd')
        )
          throw new MailError('FLAGS_REJECTED')
        results.push({ ref: item.ref, ...flags })
        continue
      }
      const moved = await c.messageMove(String(item.uid), destination, { uid: true })
      const uid = moved && moved.uidMap?.get(item.uid)
      if (!moved || !uid || !moved.uidValidity) throw new MailError('MOVE_UNVERIFIED')
      const newRef = s.checkpoint(a, token, (p) => {
        const ref = relocate(s, a, p, item, destination, Number(moved.uidValidity), uid)
        if (target && ['Trash', 'Junk', 'Drafts', 'All'].includes(roleOf(target) ?? ''))
          p.folders[destination].hidden = true
        return ref
      })
      results.push({ ref: item.ref, newRef })
      writing = false
    }
    return { account: a.address, action, destination, complete: true, results }
  } catch (e) {
    const code = e instanceof MailError ? e.message : 'IMAP_OPERATION_FAILED'
    if (writing || results.length)
      return {
        complete: false,
        action,
        results,
        code,
        unknown: writing,
        failedRef: items[results.length]?.ref,
        notAttempted: items.slice(results.length + 1).map((m) => m.ref),
      }
    throw new MailError(code)
  } finally {
    c.close()
    s.checkpoint(a, token, (p) => {
      delete p.lease
    })
  }
}
