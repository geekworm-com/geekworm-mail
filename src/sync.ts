import { roleOf, selectable } from './manage'
import { z } from 'zod'
import type { ImapFlow, ListResponse } from 'imapflow'
import { address, Config, MailError } from './model'
import { connection, flagsOf, readMessage } from './imap'
import { Store, Account } from './store'
import { mergeRanges, Range, state, Progress } from './progress'

const day = z.string().date()
export const syncSchema = z
  .object({
    account: address.optional(),
    folder: z.string().min(1).optional(),
    mode: z.enum(['status', 'incremental', 'backfill']).default('status'),
    from: day.optional(),
    until: day.optional(),
    limit: z.number().int().min(1).max(500).default(50),
  })
  .strict()
type Request = z.output<typeof syncSchema>
const date = (ms: number) => new Date(ms).toISOString().slice(0, 10)
export function status(a: Account) {
  const { lease, ...summary } = state(a.sync_state)
  return { account: a.address, busy: (lease?.expires ?? 0) > Date.now(), ...summary }
}
export function allowed(f: ListResponse, c: Config) {
  if (!selectable(f) || c.exclude?.includes(f.path)) return false
  if (c.include) return c.include.includes(f.path)
  return !['Junk', 'Trash', 'Drafts', 'Spam', 'All'].includes(roleOf(f) ?? '')
}
function issue(e: unknown) {
  if (e instanceof MailError) return e.message
  if (e instanceof z.ZodError) return 'INVALID_MESSAGE'
  const err = e as {
    code?: string
    authenticationFailed?: boolean
    tlsFailed?: boolean
    responseStatus?: string
    errcode?: number
  }
  if (err?.authenticationFailed) return 'AUTH_FAILED'
  if (err?.errcode === 5) return 'CACHE_BUSY'
  if (err?.errcode) return 'STORAGE_ERROR'
  if (err?.tlsFailed || (err?.code && /CERT|TLS|SSL|SELF_SIGNED/.test(err.code))) return 'TLS_FAILED'
  return err?.responseStatus ? 'IMAP_REJECTED' : 'IMAP_UNAVAILABLE'
}

type Counts = { added: number; updated: number; deleted: number }
async function folderSync(
  store: Store,
  a: Account,
  token: string,
  client: ImapFlow,
  folder: string,
  range: Range,
  backfill: boolean,
  budget: { left: number; deadline: number },
  counts: Counts,
  hidden: boolean,
  role?: string,
) {
  const box = await client.mailboxOpen(folder, { readOnly: true })
  const validity = Number(box.uidValidity),
    expected = box.exists
  if (!Number.isSafeInteger(validity) || validity < 1 || !box.readOnly)
    throw new MailError('UNSAFE_MAILBOX')
  const previous = state(store.account(a.address).sync_state).folders[folder]
  const p: Progress = previous?.validity === validity ? previous : { validity, covered: [] }
  p.role = role
  if (hidden) p.hidden = true
  else delete p.hidden
  const checkpoint = (edit?: () => void) =>
    store.checkpoint(a, token, (s) => {
      edit?.()
      s.folders[folder] = p
    })
  const withinTime = () => {
    if (Date.now() > budget.deadline) throw new MailError('TIME_BUDGET')
  }
  try {
    delete p.error
    p.pending = { range, remaining: 0, stage: 'scan' }
    checkpoint()
    const all = await client.search({ all: true }, { uid: true })
    if (!all || all.length !== expected || new Set(all).size !== expected || box.exists !== expected)
      throw new MailError('INCOMPLETE_UID_LIST')
    const live = new Set(all)
    const known = store.cached(a, folder, validity)
    const missing = [...known].filter((uid) => !live.has(uid))
    const present = [...known].filter((uid) => live.has(uid)).sort((x, y) => x - y)
    const high = all.reduce((max, n) => Math.max(max, n), p.high ?? 0)
    // A complete UID list detects moves and expunges. Never infer deletion from a date filter.
    const initial =
      p.high === undefined || !p.covered.some((r) => r.from <= range.from && r.until >= range.from)
    // No upper date bound for current mail. Server calendar dates can be ahead of UTC.
    const inRange =
      backfill || initial
        ? await client.search(
            { since: range.from, ...(backfill ? { before: range.until } : {}) },
            { uid: true },
          )
        : []
    if (!inRange || inRange.some((id) => !live.has(id))) throw new MailError('INCOMPLETE_RANGE')
    const candidates = new Set(inRange)
    if (!backfill && p.high !== undefined) for (const id of all) if (id > p.high) candidates.add(id)
    const failedBefore = new Set(p.gaps?.map((g) => g.uid))
    const todo = [...candidates]
      .filter((uid) => !known.has(uid))
      .sort((x, y) => Number(failedBefore.has(x)) - Number(failedBefore.has(y)) || y - x)
    const gaps: NonNullable<Progress['gaps']> = []
    p.gaps = gaps
    p.pending = { stage: 'body', range, remaining: todo.length, firstUid: todo[0] }
    checkpoint()
    // Commit each complete copy before moving to the next one. No network I/O in a transaction.
    while (todo.length && budget.left) {
      withinTime()
      const batch = todo.slice(0, Math.min(20, budget.left))
      const rows = await client.fetchAll(
        batch,
        { uid: true, flags: true, internalDate: true, headers: true, bodyStructure: true },
        { uid: true },
      )
      const byUid = new Map(rows.map((x) => [x.uid, x]))
      for (const uid of batch) {
        withinTime()
        const item = byUid.get(uid)
        try {
          if (!item) throw new MailError('INCOMPLETE_METADATA')
          const m = await readMessage(client, folder, validity, item)
          checkpoint(() => store.ingest(a.address, m))
          counts.added++
        } catch (e) {
          if (
            !(e instanceof MailError || e instanceof z.ZodError) ||
            e.message === 'LEASE_LOST' ||
            e.message === 'CONFIG_CHANGED'
          )
            throw e
          gaps.push({ uid, code: issue(e) })
        }
        budget.left--
        todo.shift()
        p.pending = {
          stage: 'body',
          range,
          remaining: todo.length + gaps.length,
          firstUid: todo[0] ?? gaps[0]?.uid,
        }
      }
    }
    if (todo.length) throw new MailError('LIMIT_REACHED')
    p.pending = { range, remaining: present.length, stage: 'flags' }
    // Refresh only flags for previously cached copies. An incomplete fetch is never deletion evidence.
    const resume = p.flagCursor ?? 0
    const start = present.findIndex((id) => id > resume)
    for (let i = start < 0 ? 0 : start; i < present.length; i += 400) {
      withinTime()
      const ids = present.slice(i, i + 400)
      const flags = (await client.fetchAll(ids, { uid: true, flags: true }, { uid: true })).map(flagsOf)
      const returned = new Set(flags.map((f) => f.uid))
      if (ids.some((id) => !returned.has(id))) throw new MailError('INCOMPLETE_FLAGS')
      p.pending.remaining = present.length - i - ids.length
      p.flagCursor = ids.at(-1)
      checkpoint(() => {
        counts.updated += store.reconcile(
          a,
          folder,
          validity,
          flags.filter((f) => known.has(f.uid)),
          [],
        ).updated
      })
    }
    delete p.flagCursor
    if (gaps.length) {
      p.pending = { stage: 'body', range, remaining: gaps.length, firstUid: gaps[0].uid }
      throw new MailError(gaps[0].code)
    }
    delete p.gaps
    if (missing.length) {
      const confirm = await client.search({ all: true }, { uid: true })
      if (
        !confirm ||
        confirm.length !== expected ||
        confirm.some((id) => !live.has(id)) ||
        new Set(confirm).size !== expected
      )
        throw new MailError('MAILBOX_CHANGED')
    }
    if (box.exists !== expected || Number(box.uidValidity) !== validity)
      throw new MailError('MAILBOX_CHANGED')
    store.checkpoint(a, token, (s) => {
      const done = {
        ...p,
        covered: mergeRanges([...p.covered, range]),
        lastSuccess: new Date().toISOString(),
      }
      if (!backfill) done.high = high
      delete done.pending
      counts.deleted += store.reconcile(a, folder, validity, [], missing).deleted
      s.folders[folder] = done
    })
  } catch (e) {
    p.error = issue(e)
    checkpoint()
    throw e
  }
}

export async function synchronize(store: Store, req: Request, connect = connection) {
  const a = store.account(req.account)
  if (
    req.mode === 'backfill'
      ? !req.from || !req.until || req.from >= req.until
      : !!(req.from || req.until)
  )
    throw new MailError('INVALID_RANGE')
  if (req.mode === 'status') {
    const summary = status(a)
    if (req.folder)
      summary.folders = Object.fromEntries(
        Object.entries(summary.folders).filter(([name]) => name === req.folder),
      )
    return summary
  }
  const cfg = JSON.parse(a.settings) as Config
  const now = Date.now()
  const range = {
    from: req.from ?? date(now - (cfg.historyDays - 1) * 86400000),
    until: req.until ?? date(now + 86400000),
  }
  const budget = { left: req.limit, deadline: now + 60000 }
  const errors: { folder?: string; code: string }[] = []
  const counts = { added: 0, updated: 0, deleted: 0, expired: 0 }
  const token = store.claim(a)
  let client: ImapFlow | undefined
  try {
    client = connect(a)
    await client.connect()
    const list = (await client.list()).filter((f) =>
      req.folder
        ? f.path === req.folder &&
          selectable(f) &&
          !cfg.exclude?.includes(f.path) &&
          (!cfg.include || cfg.include.includes(f.path))
        : allowed(f, cfg),
    )
    list.sort((x, y) => Number(y.path === 'INBOX') - Number(x.path === 'INBOX'))
    if (!list.length) throw new MailError('NO_MATCHING_FOLDERS')
    if (!req.folder)
      for (const folder of cfg.include ?? []) {
        if (!cfg.exclude?.includes(folder) && !list.some((f) => f.path === folder))
          errors.push({ folder, code: 'FOLDER_NOT_FOUND' })
      }
    for (const f of list) {
      if (Date.now() > budget.deadline) {
        errors.push({ folder: f.path, code: 'TIME_BUDGET' })
        continue
      }
      try {
        await folderSync(
          store,
          a,
          token,
          client,
          f.path,
          range,
          req.mode === 'backfill',
          budget,
          counts,
          !allowed(f, cfg),
          roleOf(f),
        )
      } catch (e) {
        errors.push({ folder: f.path, code: issue(e) })
      }
    }
    const days = cfg.deletedRetentionDays
    if (days && !errors.length && !req.folder && req.mode === 'incremental') {
      counts.expired = store.checkpoint(a, token, () => store.expireDeleted(a, days))
    }
  } catch (e) {
    errors.push({ code: issue(e) })
  } finally {
    client?.close()
    store.checkpoint(a, token, (s) => {
      delete s.lease
      s.lastError = errors[0]?.code
    })
  }
  return { ...status(store.account(a.address)), range, ...counts, errors, complete: !errors.length }
}
