import { z } from 'zod'
import { createHash } from 'node:crypto'
import { address, MailError } from './model'
import { state } from './progress'
import type { Account, Store } from './store'

const text = z.string().trim().min(1).max(512)
const page = {
  account: address.optional(),
  limit: z.number().int().min(1).max(200).default(50),
  cursor: z.string().max(4096).optional(),
  includeDeleted: z.boolean().optional(),
}
const date = z.union([z.string().date(), z.string().datetime({ offset: true })])
export const searchSchema = z
  .object({
    ...page,
    folder: text.optional(),
    query: z.string().max(512).optional(),
    keywords: z.array(text).max(20).optional(),
    match: z.enum(['all', 'any']).default('all'),
    field: z.enum(['both', 'subject', 'body']).default('both'),
    from: date.optional(),
    until: date.optional(),
    sender: text.optional(),
    recipient: text.optional(),
    replyTo: text.optional(),
    unread: z.boolean().optional(),
    flagged: z.boolean().optional(),
    label: text.optional(),
    hasAttachment: z.boolean().optional(),
    latest: z.boolean().optional(),
  })
  .strict()
export const threadSchema = z.object({ ...page, ref: text }).strict()
export const getSchema = z
  .object({
    account: page.account,
    ref: text.optional(),
    refs: z.array(text).min(1).max(50).optional(),
    raw: z.boolean().optional(),
    headers: z.boolean().optional(),
    format: z.enum(['text', 'html', 'both']).default('text'),
    maxChars: z.number().int().min(1).max(200000).default(32000),
    offset: z.number().int().nonnegative().default(0),
    hideQuotes: z.boolean().optional(),
  })
  .strict()
export function read(s: Store, opt: z.output<typeof getSchema>) {
  let remaining = 200000
  function one(ref: string) {
    const m = s.get(ref, opt.account, true)
    const body = String(m.body)
    const visible = opt.hideQuotes
      ? body
          .split(
            /^(?:[ \t]*>|On [^\n]+ wrote:\s*$|在[^\n]+写道[：:]|[- ]{2,}(?:Original Message|原始邮件)[- ]{2,})/im,
            1,
          )[0]
          .trimEnd()
      : body
    const lengths: Record<string, { total: number; nextOffset: number | null }> = {}
    function pageText(key: string, value: string) {
      const chars = Array.from(value)
      const end = Math.min(chars.length, opt.offset + Math.min(remaining, opt.maxChars))
      remaining -= Math.max(0, end - opt.offset)
      lengths[key] = { total: chars.length, nextOffset: end < chars.length ? end : null }
      return chars.slice(opt.offset, end).join('')
    }
    return {
      ...m,
      body: !opt.raw && opt.format === 'html' ? undefined : pageText('body', visible),
      quotesHidden: visible !== body,
      headers: opt.raw || opt.headers ? m.headers : undefined,
      html: opt.raw || opt.format !== 'text' ? pageText('html', String(m.html)) : undefined,
      lengths,
      truncated: Object.values(lengths).some((x) => x.nextOffset !== null),
    }
  }
  if (!!opt.ref === !!opt.refs) throw new MailError('INVALID_INPUT')
  if (opt.ref) return one(opt.ref)
  const items = opt.refs!.map((ref) => {
    try {
      return { ref, status: 'ok', data: one(ref) }
    } catch (e) {
      if (!(e instanceof MailError)) throw e
      return { ref, status: 'error', code: e.message }
    }
  })
  return { items, complete: items.every((i) => i.status === 'ok') }
}
const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('base64url')
const cursorSchema = z.object({
  key: z.string(),
  max: z.number().int().nonnegative(),
  offset: z.number().int().positive(),
  stamp: z.string(),
  ok: z.boolean(),
})
type Row = Record<string, string | number | null>
const fields =
  'id,record_id,priority,subject,seen,flagged,labels,folder,received_at,sent_at,from_addr,to_addr,cc,reply_to,deleted_at,message_id,mail_key,in_reply_to,refs,body_preview,EXISTS(SELECT 1 FROM attachments WHERE message_row=messages.id) AS files'
const current =
  "account_id=? AND id<=? AND NOT EXISTS(SELECT 1 FROM json_each(?, '$.folders') f WHERE f.key=messages.folder AND json_extract(f.value,'$.validity')<>messages.uid_validity)"
function listItem(a: Account, r: Row) {
  return {
    ref: [a.db_id, a.id, r.record_id].join('/'),
    account: a.address,
    mailKey: r.mail_key,
    messageId: r.message_id,
    inReplyTo: r.in_reply_to,
    references: r.refs,
    subject: r.subject,
    priority: r.priority,
    from: r.from_addr,
    to: r.to_addr,
    cc: r.cc,
    replyTo: r.reply_to,
    replyAddress: r.reply_to || r.from_addr,
    receivedAt: r.received_at,
    sentAt: r.sent_at,
    folder: r.folder,
    seen: !!r.seen,
    flagged: !!r.flagged,
    labels: JSON.parse(String(r.labels)),
    deletedAt: r.deleted_at,
    hasAttachment: !!r.files,
    preview: r.body_preview,
  }
}
// Fetch a whole page at once and restore its snapshot order.
function pageItems(s: Store, a: Account, page: Row[]) {
  if (!page.length) return []
  const ids = page.map((r) => r.id)
  const rows = s.db
    .prepare('SELECT ' + fields + ' FROM messages WHERE id IN (SELECT value FROM json_each(?))')
    .all(JSON.stringify(ids)) as Row[]
  const byId = new Map(rows.map((r) => [r.id, r]))
  return ids.map((id) => listItem(a, byId.get(id)!))
}

function snapshot(
  s: Store,
  a: Account,
  opt: z.output<typeof searchSchema> | z.output<typeof threadSchema>,
  ok: boolean,
) {
  const { cursor, limit, ...filters } = opt
  const key = digest([a.id, a.db_id, filters, Intl.DateTimeFormat().resolvedOptions().timeZone])
  if (cursor !== undefined) {
    try {
      const data = cursorSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString()))
      if (data.key === key) return data
    } catch {}
    throw new MailError('INVALID_CURSOR')
  }
  return {
    key,
    offset: 0,
    max: Number(
      s.db.prepare('SELECT coalesce(max(id),0) n FROM messages WHERE account_id=?').get(a.id)!.n,
    ),
    stamp: '',
    ok,
  }
}
function paginate(p: ReturnType<typeof snapshot>, limit: number, rows: Row[]) {
  const stamp = digest(rows.map((x) => [x.record_id, x.seen, x.flagged, x.labels, x.deleted_at]))
  if (p.offset && stamp !== p.stamp) throw new MailError('RESULT_CHANGED_REFRESH')
  const offset = p.offset + limit
  const nextCursor =
    offset < rows.length
      ? Buffer.from(JSON.stringify({ ...p, offset, stamp })).toString('base64url')
      : null
  return {
    total: rows.length,
    count: rows.slice(p.offset, offset).length,
    truncated: !!nextCursor,
    nextCursor,
  }
}
const iso = (v: string) => new Date(v.length === 10 ? v + 'T00:00:00' : v).toISOString()
export function interval(o: z.output<typeof searchSchema>) {
  const from = o.from && iso(o.from),
    until = o.until && iso(o.until)
  if (from && until && from >= until) throw new MailError('INVALID_RANGE')
  return { from, until }
}
export function search(s: Store, o: z.output<typeof searchSchema>, ok = true) {
  const a = s.account(o.account)
  const p = snapshot(s, a, o, ok)
  const params: (string | number)[] = [a.id, p.max]
  const where = ['account_id=? AND id<=?']
  const progress = state(a.sync_state).folders
  // Build folder sets once per search. Untracked folders remain visible.
  if (o.folder) {
    const validity = progress[o.folder]?.validity
    if (validity !== undefined) {
      where.push('uid_validity=?')
      params.push(validity)
    }
  } else if (Object.keys(progress).length) {
    where.push(`(folder NOT IN (SELECT key FROM json_each(?, '$.folders'))
      OR (folder,uid_validity) IN (SELECT key,json_extract(value,'$.validity')
        FROM json_each(?, '$.folders') WHERE ? OR NOT coalesce(json_extract(value,'$.hidden'),0)))`)
    params.push(a.sync_state, a.sync_state, +!!o.includeDeleted)
  }
  const { from, until } = interval(o)
  const words = [o.query?.trim() || '', ...(o.keywords ?? [])].filter(Boolean)
  const scope = JSON.stringify(o.folder ?? null)
  const track =
    !s.readOnly &&
    o.latest &&
    !words.length &&
    !from &&
    !until &&
    !o.sender &&
    !o.recipient &&
    !o.replyTo &&
    !o.includeDeleted &&
    o.unread === undefined &&
    o.flagged === undefined &&
    !o.label &&
    o.hasAttachment === undefined
  const boundary = track ? JSON.parse(a.list_state)[scope] : undefined
  if (boundary) {
    for (const [folder, b] of Object.entries(
      boundary as Record<string, { validity: number; uid: number }>,
    )) {
      where.push('NOT (folder=? AND uid_validity=? AND uid<=?)')
      params.push(folder, b.validity, b.uid)
    }
  }
  if (!o.includeDeleted) where.push('deleted_at IS NULL')
  function add(sql: string, v: string | number | undefined) {
    if (v !== undefined) {
      where.push(sql)
      params.push(v)
    }
  }
  add('folder=?', o.folder)
  add('received_at>=?', from)
  add('received_at<?', until)
  add('instr(lower(from_addr),lower(?))', o.sender)
  add("instr(lower(to_addr||', '||cc),lower(?))", o.recipient)
  add("instr(lower(coalesce(nullif(reply_to,''),from_addr)),lower(?))", o.replyTo)
  add('seen=?', o.unread === undefined ? undefined : +!o.unread)
  add(
    '(labels IS NULL OR EXISTS(SELECT 1 FROM json_each(labels) WHERE value=? COLLATE NOCASE))',
    o.label,
  )
  add('flagged=?', o.flagged === undefined ? undefined : +o.flagged)
  add(
    'EXISTS(SELECT 1 FROM attachments WHERE message_row=messages.id)=?',
    o.hasAttachment === undefined ? undefined : +o.hasAttachment,
  )
  if (words.length)
    where.push(
      '(' +
        words
          .map((w) => {
            if (Array.from(w).length >= 3) {
              params.push(
                (o.field === 'both' ? '' : o.field + ':') + '"' + w.replaceAll('"', '""') + '"',
              )
              return 'id IN (SELECT rowid FROM search_index WHERE search_index MATCH ?)'
            }
            return (
              '(' +
              (o.field === 'both' ? ['subject', 'body'] : [o.field])
                .map((col) => {
                  params.push(w)
                  return 'instr(lower(' + col + '),lower(?))'
                })
                .join(' OR ') +
              ')'
            )
          })
          .join(o.match === 'any' ? ' OR ' : ' AND ') +
        ')',
    )
  const lookup = () =>
    s.db
      .prepare(
        'SELECT id,record_id,seen,flagged,labels,deleted_at FROM messages WHERE ' +
          where.join(' AND ') +
          ' ORDER BY received_at DESC,id DESC',
      )
      .all(...params) as Row[]
  let rows: Row[]
  let indexRebuilt = false
  try {
    rows = lookup()
  } catch (err) {
    const failure = err as { errcode?: number; message: string }
    if (
      !words.length ||
      !(failure.errcode === 267 || /no such table: (?:main\.)?search_index\b/.test(failure.message))
    )
      throw err
    if (s.readOnly) throw new MailError('CACHE_INDEX_REPAIR_REQUIRED')
    s.repairIndex()
    indexRebuilt = true
    rows = lookup()
  }
  // Count unknowns inside the same filtered scope, but never return them as matches.
  const unknownLabels = o.label ? rows.filter((r) => r.labels === null).length : 0
  if (unknownLabels) rows = rows.filter((r) => r.labels !== null)
  const info = paginate(p, o.limit, rows)
  const items = pageItems(s, a, rows.slice(p.offset, p.offset + o.limit))
  const { folders, gaps } = coverage(a, o)
  if (
    track &&
    p.ok &&
    !info.truncated &&
    folders.every((f) => progress[f]?.lastSuccess && !progress[f].error && !progress[f].pending)
  ) {
    const next = Object.fromEntries(
      folders.map((f) => {
        const validity = progress[f]?.validity ?? 0
        const uid = s.db
          .prepare(
            'SELECT coalesce(max(uid),0) n FROM messages WHERE account_id=? AND folder=? AND uid_validity=? AND id<=?',
          )
          .get(a.id, f, validity, p.max)!.n
        return [f, { validity, uid }]
      }),
    )
    const saved = JSON.parse(a.list_state)
    saved[scope] = next
    s.db.prepare('UPDATE accounts SET list_state=? WHERE id=?').run(JSON.stringify(saved), a.id)
  }
  return {
    account: a.address,
    items,
    ...info,
    indexRebuilt,
    flaggedCount: rows.filter((x) => x.flagged).length,
    unreadCount: rows.filter((x) => !x.seen).length,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    range: {
      from,
      until,
      after: boundary,
      first: !!track && !boundary,
      cachedIntervals: Object.fromEntries(folders.map((f) => [f, progress[f]?.covered ?? []])),
    },
    scope: 'cached',
    gaps,
    ...(o.label ? { unknownLabels } : {}),
    coverageKnown:
      !unknownLabels &&
      !!folders.length &&
      !gaps.length &&
      folders.every((f) => progress[f]?.lastSuccess && !progress[f]?.pending && !progress[f]?.error),
    complete: !unknownLabels && p.ok && (!(o.from || o.until) || (folders.length > 0 && !gaps.length)),
  }
}

export function thread(s: Store, o: z.output<typeof threadSchema>) {
  const { account: a, row: root } = s.resolve(o.ref, o.account)
  const p = snapshot(s, a, o, true)
  const rows = s.db
    .prepare(
      'SELECT id,record_id,seen,flagged,labels,deleted_at,mail_key,message_id,refs,in_reply_to FROM messages WHERE ' +
        current +
        (o.includeDeleted ? '' : ' AND deleted_at IS NULL') +
        ' ORDER BY coalesce(sent_at,received_at),id',
    )
    .all(a.id, p.max, a.sync_state) as Row[]
  const byId = new Map<string, Row[]>()
  const edges = new Map<Row, Set<Row>>()
  const missing = new Map<Row, string[]>()
  const ambiguous = new Set<string>()
  const connect = (r: Row, t: Row) => {
    edges.get(r)!.add(t)
    edges.get(t)!.add(r)
  }
  for (const r of rows) {
    edges.set(r, new Set())
    if (r.message_id && r.mail_key === r.message_id) {
      const id = String(r.message_id)
      const group = byId.get(id) ?? []
      group.push(r)
      byId.set(id, group)
    }
  }
  const diff = s.db.prepare(
    'SELECT 1 FROM messages x JOIN messages y ON y.id=? WHERE x.id=? AND (x.subject<>y.subject OR x.body<>y.body OR x.from_addr<>y.from_addr OR x.html<>y.html OR x.sent_at IS NOT y.sent_at OR x.in_reply_to<>y.in_reply_to OR x.refs<>y.refs)',
  )
  for (const [id, group] of byId) {
    if (group.length === 1) continue
    if (group.some((t) => diff.get(t.id, group[0].id))) ambiguous.add(id)
    else for (const t of group.slice(1)) connect(t, group[0])
  }
  for (const r of rows) {
    const ids = (String(r.in_reply_to) + ' ' + r.refs).match(/<[^<>\s]+@[^<>\s]+>/g) ?? []
    for (const id of new Set(ids)) {
      const parent = byId.get(id)?.[0]
      if (parent && !ambiguous.has(id)) connect(r, parent)
      else missing.set(r, [...(missing.get(r) ?? []), id])
    }
  }
  const start = rows.find((r) => r.id === root.id)
  if (!start) throw new MailError(root.deleted_at ? 'INCLUDE_DELETED_REQUIRED' : 'STALE_REF')
  const found = new Set([start])
  for (const r of found) for (const t of edges.get(r)!) found.add(t)
  const timeline = rows.filter((r) => found.has(r))
  const info = paginate(p, o.limit, timeline)
  const items = pageItems(s, a, timeline.slice(p.offset, p.offset + o.limit))
  const unresolved = new Set(timeline.flatMap((r) => missing.get(r) ?? []))
  for (const r of timeline) if (ambiguous.has(String(r.message_id))) unresolved.add(String(r.message_id))
  return {
    account: a.address,
    ...info,
    items,
    unresolved: [...unresolved].map((id) => ({
      id,
      reason: ambiguous.has(id) ? 'ambiguous' : 'missing',
    })),
    scope: 'Only cached messages in this account. Private or unsynced replies may be missing.',
    folders: state(a.sync_state).folders,
  }
}

export function coverage(a: Account, o: z.output<typeof searchSchema>) {
  const progress = state(a.sync_state).folders
  const { from, until } = interval(o)
  const folders = o.folder
    ? [o.folder]
    : Object.keys(progress).filter((f) => o.includeDeleted || !progress[f].hidden)
  const gaps = folders.flatMap((folder) => {
    const f = progress[folder]
    if (!f?.covered.length) return [{ folder, from: o.from, until: o.until }]
    const missing = []
    // Use the same instants as the SQL filter. Coverage is stored as half-open days.
    let start = from?.slice(0, 10) ?? f.covered[0].from
    const end = until
      ? new Date(Date.parse(until) + 86399999).toISOString().slice(0, 10)
      : f.covered.at(-1)!.until
    if (!from && until) missing.push({ folder, from: undefined, until: end < start ? end : start })
    if (o.from && !o.until && start >= end) return [{ folder, from: start, until: undefined }]
    for (const r of f.covered) {
      if (start >= end) break
      if (start < r.from) missing.push({ folder, from: start, until: r.from < end ? r.from : end })
      if (r.until > start) start = r.until
    }
    if (start < end) missing.push({ folder, from: start, until: end })
    return missing
  })
  return { folders, gaps }
}
