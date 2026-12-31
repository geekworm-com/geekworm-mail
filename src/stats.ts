import { z } from 'zod'
import parse from 'nodemailer/lib/addressparser'
import { Store } from './store'
import { state } from './progress'
import { searchSchema, coverage, interval } from './query'
import { synchronize, syncSchema } from './sync'
import { MailError } from './model'

export const statsSchema = searchSchema
  .pick({ account: true, folder: true, from: true, until: true, latest: true })
  .extend({
    today: z.boolean().optional(),
    groupBy: z.enum(['folder', 'label', 'sender', 'domain']).optional(),
  })
  .strict()
export const localStatsSchema = statsSchema.omit({ latest: true })
function filtersFor(req: z.output<typeof statsSchema>) {
  if (req.today) {
    if (req.from || req.until) throw new MailError('INVALID_RANGE')
    const day = new Date()
    day.setHours(0, 0, 0, 0)
    req.from = day.toISOString()
    day.setDate(day.getDate() + 1)
    req.until = day.toISOString()
  }
  const { groupBy, ...filters } = req
  delete filters.today
  const o = searchSchema.parse(filters)
  const { from, until } = interval(o)
  return { groupBy, o, from, until }
}
export function localStats(s: Store, input: unknown) {
  return aggregate(s, filtersFor(localStatsSchema.parse(input)))
}
export async function stats(s: Store, input: unknown) {
  const filters = filtersFor(statsSchema.parse(input))
  const { o } = filters
  const owner = s.account(o.account)
  o.account = owner.address
  const sync = o.latest
    ? await synchronize(
        s,
        syncSchema.parse({ account: owner.address, folder: o.folder, mode: 'incremental' }),
      )
    : undefined
  return aggregate(s, filters, sync)
}
function aggregate(
  s: Store,
  { groupBy, o, from, until }: ReturnType<typeof filtersFor>,
  sync?: Awaited<ReturnType<typeof synchronize>>,
) {
  const a = s.account(o.account)
  const { folders, gaps } = coverage(a, o)
  const progress = state(a.sync_state).folders
  const scope = new Set(folders)
  const groups = new Map<string, number>()
  let total = 0,
    unread = 0,
    flagged = 0,
    received = 0,
    sent = 0,
    unknownRole = 0,
    unknownLabels = 0
  const rows = s.db
    .prepare(
      `SELECT folder,uid_validity,seen,flagged,from_addr,labels,count(*) n FROM messages
 WHERE account_id=? AND deleted_at IS NULL AND (? IS NULL OR folder=?) AND (? IS NULL OR received_at>=?) AND (? IS NULL OR received_at<?)
 GROUP BY folder,uid_validity,seen,flagged,from_addr,labels`,
    )
    .iterate(
      a.id,
      o.folder ?? null,
      o.folder ?? null,
      from ?? null,
      from ?? null,
      until ?? null,
      until ?? null,
    )
  for (const row of rows) {
    const folder = String(row.folder),
      f = progress[folder],
      n = Number(row.n)
    if (f && (f.validity !== row.uid_validity || (!o.folder && f.hidden))) continue
    scope.add(folder)
    total += n
    if (!row.seen) unread += n
    if (row.flagged) flagged += n
    if (f?.role === 'Sent') sent += n
    else if (f?.role === 'Inbox' || folder.toLowerCase() === 'inbox') received += n
    else unknownRole += n
    if (!row.labels) unknownLabels += n
    if (!groupBy) continue
    const sender = parse(String(row.from_addr), { flatten: true })[0]?.address?.toLowerCase() || ''
    const keys: string[] =
      groupBy === 'label'
        ? (JSON.parse(String(row.labels)) ?? [])
        : [groupBy === 'folder' ? folder : groupBy === 'sender' ? sender : (sender.split('@')[1] ?? '')]
    for (const key of keys) groups.set(key, (groups.get(key) ?? 0) + n)
  }
  const lastSuccess = Object.fromEntries([...scope].map((k) => [k, progress[k]?.lastSuccess ?? null]))
  const fresh = !sync || ('complete' in sync && sync.complete)
  const coverageComplete =
    !!fresh &&
    (groupBy !== 'label' || !unknownLabels) &&
    scope.size > 0 &&
    !gaps.length &&
    [...scope].every(
      (k) =>
        progress[k]?.lastSuccess &&
        !progress[k].pending &&
        !progress[k].error &&
        !progress[k].gaps?.length,
    )
  return {
    account: a.address,
    folder: o.folder,
    from,
    until,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    total,
    unread,
    flagged,
    received,
    sent,
    unknownRole,
    unknownLabels,
    groupBy,
    groups: Object.fromEntries(groups),
    source: sync && fresh ? 'refreshed' : 'local',
    coverageComplete,
    gaps,
    lastSuccess,
    sync,
    complete:
      !!fresh && ((!o.from && !o.until) || coverageComplete) && (groupBy !== 'label' || !unknownLabels),
  }
}
