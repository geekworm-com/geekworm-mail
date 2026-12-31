import { createHash } from 'node:crypto'
import { simpleParser, AddressObject } from 'mailparser'
import { connection } from './imap'
import { special } from './manage'
import { Account, Store } from './store'
import { address, MailError } from './model'

function reference(a: Account, folder: string, validity: number, uid: number) {
  return [a.db_id, a.id, 'draft', Buffer.from(folder).toString('base64url'), validity, uid].join('/')
}
function location(s: Store, ref: string, email?: string) {
  const [db, id, kind, dir, v, u, ...extra] = ref.split('/')
  if (kind !== 'draft' || extra.length || !dir || !/^\d+$/.test(v) || !/^\d+$/.test(u) || !Number(u))
    throw new MailError('INVALID_DRAFT_REF')
  const owner = s.db
    .prepare('SELECT address FROM accounts WHERE active=1 AND id=? AND db_id=?')
    .get(id, db)
  if (!owner || (email && email !== owner.address)) throw new MailError('INVALID_DRAFT_REF')
  return {
    a: s.account(String(owner.address)),
    folder: Buffer.from(dir, 'base64url').toString(),
    validity: Number(v),
    uid: Number(u),
  }
}
export async function listDrafts(s: Store, email?: string, limit = 50, offset = 0) {
  const a = s.account(email),
    c = connection(a)
  try {
    await c.connect()
    const folder = special(await c.list(), 'Drafts')
    const box = await c.mailboxOpen(folder, { readOnly: true })
    if (!box.readOnly || !box.uidValidity) throw new MailError('UNSAFE_MAILBOX')
    const last = box.exists - offset
    const rows =
      last > 0
        ? await c.fetchAll(Math.max(1, last - limit + 1) + ':' + last, {
            uid: true,
            envelope: true,
            flags: true,
          })
        : []
    return {
      account: a.address,
      folder,
      total: box.exists,
      nextOffset: last > limit ? offset + limit : null,
      items: rows
        .reverse()
        .map((r) => ({
          ref: reference(a, folder, Number(box.uidValidity), r.uid),
          subject: r.envelope?.subject,
          to: r.envelope?.to,
          date: r.envelope?.date,
        })),
    }
  } finally {
    c.close()
  }
}
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
function recipients(value?: AddressObject | AddressObject[]) {
  return [value ?? []].flat().flatMap((v) => v.value.map((r) => address.parse(r.address)))
}
async function fetchSource(
  c: ReturnType<typeof connection>,
  loc: ReturnType<typeof location>,
  write = false,
) {
  const box = await c.mailboxOpen(loc.folder, { readOnly: !write })
  if (box.path !== loc.folder || box.readOnly === write || Number(box.uidValidity) !== loc.validity)
    throw new MailError('STALE_DRAFT')
  const item = await c.fetchOne(String(loc.uid), { uid: true, source: true, flags: true }, { uid: true })
  if (!item || item.uid !== loc.uid || !item.source || item.flags?.has('\\Deleted'))
    throw new MailError('STALE_DRAFT')
  return item.source
}
export async function readDraft(s: Store, ref: string, email?: string) {
  const loc = location(s, ref, email),
    c = connection(loc.a)
  try {
    await c.connect()
    if (special(await c.list(), 'Drafts') !== loc.folder) throw new MailError('STALE_DRAFT')
    const raw = await fetchSource(c, loc)
    const m = await simpleParser(raw, { skipImageLinks: true, skipTextToHtml: true })
    const files = m.attachments.map((f, i) => ({
      content: f.content,
      sha256: sha(f.content),
      size: f.content.length,
      name: (f.filename || 'part-' + i).replace(/[\\/\r\n]/g, '_'),
      cid: f.cid,
    }))
    return {
      a: loc.a,
      version: sha(raw),
      files,
      fields: {
        ref,
        account: loc.a.address,
        subject: m.subject ?? '',
        to: recipients(m.to),
        cc: recipients(m.cc),
        bcc: recipients(m.bcc),
        body: m.html || m.text || '',
        format: m.html ? ('html' as const) : ('text' as const),
        text: m.text,
        inReplyTo: m.inReplyTo,
        references: [m.references ?? []].flat(),
      },
    }
  } finally {
    c.close()
  }
}
export async function trashDraft(s: Store, ref: string, version: string) {
  const loc = location(s, ref),
    c = connection(loc.a)
  try {
    await c.connect()
    const list = await c.list()
    const trash = special(list, 'Trash')
    if (!c.capabilities.has('MOVE') || special(list, 'Drafts') !== loc.folder || trash === loc.folder)
      throw new MailError('MOVE_UNSUPPORTED')
    if (sha(await fetchSource(c, loc, true)) !== version) throw new MailError('PREVIEW_CHANGED')
    const moved = await c.messageMove(String(loc.uid), trash, { uid: true })
    if (!moved) throw new MailError('MOVE_UNVERIFIED')
    return { folder: trash, uid: moved.uidMap?.get(loc.uid) }
  } finally {
    c.close()
  }
}
export function appendedRef(a: Account, folder: string, uid?: number, validity?: bigint | number) {
  return uid && validity ? reference(a, folder, Number(validity), uid) : undefined
}
