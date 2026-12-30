import { originalQuote, plainAlternative } from './quote'
import { z } from 'zod'
import { createHash, randomUUID } from 'node:crypto'
import { join, basename, isAbsolute } from 'node:path'
import { existsSync, readFileSync, writeFileSync, statSync, readdirSync, rmSync } from 'node:fs'
import MarkdownIt = require('markdown-it')
import { createTransport } from 'nodemailer'
import parse from 'nodemailer/lib/addressparser'
import { address, Config, MailError } from './model'
import { dataRoot, readSecret } from './local'
import { protectPreview, unprotectPreview } from '@platform/local'
import { special } from './manage'
import { connection } from './imap'
import type { Store, Account } from './store'
declare const VERSION: string

const line = z
  .string()
  .min(1)
  .max(998)
  .regex(/^[^\r\n\0]+$/)
const emails = z.array(address).max(100)
const draft = z
  .object({
    account: address.optional(),
    action: z.enum(['new', 'reply', 'replyAll']).default('new'),
    ref: z.string().optional(),
    quote: z.boolean().optional(),
    to: emails.optional(),
    cc: emails.optional(),
    bcc: emails.optional(),
    subject: line.optional(),
    format: z.enum(['text', 'markdown', 'html']).default('text'),
    body: z.string().max(300000).optional(),
    bodyFile: line.optional(),
    attachments: z
      .array(
        z
          .object({
            path: line,
            name: line.optional(),
            cid: z
              .string()
              .regex(/^[\w.@-]+$/)
              .optional(),
          })
          .strict(),
      )
      .max(50)
      .default([]),
  })
  .strict()
export const sendSchema = draft.partial().extend({
  mode: z.enum(['preview', 'draft', 'submit']).default('preview'),
  previewId: z.string().uuid().optional(),
  confirmed: z.boolean().optional(),
})
type Draft = z.output<typeof draft>
function file(path: string) {
  try {
    if (!isAbsolute(path) || !statSync(path).isFile()) throw Error()
    return readFileSync(path)
  } catch {
    throw new MailError('FILE_UNREADABLE')
  }
}
const digest = (v: string | Buffer) => createHash('sha256').update(v).digest('hex')
function targets(value: unknown) {
  return parse(String(value || ''), { flatten: true }).map((t) => t.address || '')
}
async function compose(s: Store, d: Draft, id: string) {
  if ((d.action === 'new') !== (d.ref === undefined) || d.ref === '') throw new MailError('INVALID_REF')
  const original = d.ref ? s.resolve(d.ref, d.account) : undefined
  const a = original?.account ?? s.account(d.account),
    r = original?.row
  const cfg = JSON.parse(a.settings) as Config
  const warnings: string[] = []
  let primary = d.to
  let copies = d.cc
  let subject = d.subject
  let inReplyTo: string | undefined
  let references: string[] = []
  if (r) {
    const from = targets(r.from_addr),
      reply = targets(r.reply_to)
    const hasHeader = /^reply-to:/im.test(String(r.headers))
    const candidates = r.reply_to || hasHeader ? reply : from
    if (hasHeader || r.reply_to)
      if (JSON.stringify(from) !== JSON.stringify(reply)) warnings.push('REPLY_TO_DIFFERS')
    const ambiguous =
      candidates.length !== 1 ||
      !address.safeParse(candidates[0]).success ||
      (String(r.headers).match(/^reply-to:/gim)?.length ?? 0) > 1 ||
      /[\r\n;]/.test(String(r.reply_to))
    if (ambiguous && !primary) throw new MailError('EXPLICIT_TO_REQUIRED')
    if (ambiguous) warnings.push('AMBIGUOUS_TARGET_OVERRIDDEN')
    if (primary && JSON.stringify(primary) !== JSON.stringify(candidates))
      warnings.push('EXPLICIT_RECIPIENT_OVERRIDE')
    primary ??= candidates
    if (d.action === 'replyAll') {
      if (!d.to) primary = [...primary, ...targets(r.to_addr)]
      copies ??= [...targets(r.cc), ...cfg.cc]
    }
    subject ??= 'Re: ' + String(r.subject).replace(/^(\s*(re|回复|答复)\s*[:：]\s*)+/i, '')
    if (r.message_id && r.mail_key === r.message_id) {
      inReplyTo = String(r.message_id)
      references = [
        ...new Set([
          ...(String(r.refs || r.in_reply_to).match(/<[^<>\s@]+@[^<>\s@]+>/g) ?? []),
          inReplyTo,
        ]),
      ]
    } else warnings.push('NO_VALID_MESSAGE_ID')
  }
  const used = new Set<string>(d.action === 'replyAll' ? [a.address, ...(cfg.aliases ?? [])] : [])
  const unique = (values: string[]) =>
    emails.parse(values).filter((x) => {
      if (used.has(x)) return false
      used.add(x)
      return true
    })
  const to = unique(primary ?? []),
    cc = unique(copies ?? cfg.cc),
    bcc = unique(d.bcc ?? [])
  if (!to.length || !subject?.trim()) throw new MailError('RECIPIENT_OR_SUBJECT_REQUIRED')
  if ((d.body === undefined) === (d.bodyFile === undefined)) throw new MailError('BODY_REQUIRED')
  const body = d.bodyFile ? file(d.bodyFile).toString('utf8') : d.body!
  if (!body.trim() || body.length > 300000) throw new MailError('INVALID_BODY')
  let html =
    d.format === 'markdown'
      ? new MarkdownIt({ html: false }).render(body)
      : d.format === 'html'
        ? body
        : undefined
  const cids = new Set<string>()
  const files = d.attachments.map((f) => {
    const content = file(f.path)
    const name = f.name ?? basename(f.path)
    if (/[\\/\r\n\0]/.test(name)) throw new MailError('INVALID_FILENAME')
    if (f.cid) {
      if (cids.has(f.cid) || !html?.includes('cid:' + f.cid)) throw new MailError('INVALID_CID')
      cids.add(f.cid)
    }
    return { name, cid: f.cid, content, sha256: digest(content), size: content.length }
  })
  for (const match of html?.matchAll(/\bcid:([^"'\s>]+)/gi) ?? [])
    if (!cids.has(match[1])) throw new MailError('MISSING_INLINE_IMAGE')
  if (d.quote && !r) throw new MailError('INVALID_REF')
  const quote = r && d.ref && d.quote !== false
    ? await originalQuote(s, d.ref, r, id, html !== undefined, warnings)
    : undefined
  let text = html === undefined ? body : plainAlternative(html)
  if (quote) {
    text += '\n\n' + quote.text
    if (html !== undefined) {
      const end = html.search(/<\/body\s*>/i)
      html = end < 0 ? html + quote.html : html.slice(0,end) + quote.html + html.slice(end)
    }
    files.push(...quote.images)
  }
  const preview = {
    quote: !!quote,
    quotedImages: quote?.images.length ?? 0,
    omittedImages: quote?.omitted ?? 0,
    text,
    action: d.action,
    ref: d.ref,
    from: a.address,
    to,
    cc,
    bcc,
    subject: line.parse(subject),
    body,
    format: d.format,
    html,
    attachments: files.map(({ content, ...f }) => f),
    messageId: '<' + id + '@' + a.address.split('@')[1] + '>',
    inReplyTo,
    references,
    originalFrom: r?.from_addr,
    replyTo: r?.reply_to,
    warnings,
  }
  return { a, preview, files, hash: digest(JSON.stringify([a.id, a.settings, preview])) }
}
export function smtpTransport(a: Account, supplied?: string) {
  const { smtp } = JSON.parse(a.settings) as Config
  const secret = supplied ? Buffer.from(supplied) : readSecret(a)
  const transport = createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.security !== 'starttls',
    requireTLS: smtp.security === 'starttls',
    tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
    connectionTimeout: 15000,
    socketTimeout: 30000,
    greetingTimeout: 15000,
    auth: { user: a.address, pass: secret.toString() },
    disableFileAccess: true,
    disableUrlAccess: true,
  })
  secret.fill(0)
  return transport
}

async function sentCopy(a: Account, id: string) {
  try {
    const c = connection(a)
    try {
      await c.connect()
      const sent = special(await c.list(), 'Sent')
      const box = await c.mailboxOpen(sent, { readOnly: true })
      if (!box.readOnly) return 'unverified'
      const hits = await c.search({ header: { 'message-id': id } }, { uid: true })
      if (!hits) return 'unverified'
      if (!hits.length) return 'not_seen_yet'
      const rows = await c.fetchAll(hits, { envelope: true }, { uid: true })
      return rows.some((row) => row.envelope?.messageId === id) ? 'found' : 'not_seen_yet'
    } finally {
      c.close()
    }
  } catch {
    return 'unverified'
  }
}
function smtpReply(response?: string, fallback?: number) {
  const match = response?.match(/^([245]\d{2})(?=[ -]|$)/)
  if (!match) return { smtpCode: fallback }
  return {
    smtpCode: Number(match[1]),
    smtpResponse: response!.slice(0, 512).replace(/[\x00-\x1f\x7f]+/g, ' '),
  }
}

type SmtpFailure = { responseCode?: number; response?: string; command?: string; code?: string }
function refusalDetails(info: unknown) {
  const errors = (info as { rejectedErrors?: (SmtpFailure & { recipient: string })[] }).rejectedErrors
  if (!errors?.length) return {}
  return {
    rejectedDetails: errors.map((e) => ({
      recipient: e.recipient,
      ...smtpReply(e.response, e.responseCode),
    })),
  }
}

const lifetime = 30 * 60 * 1000
export async function send(s: Store, o: z.output<typeof sendSchema>, keys: string[]) {
  const { mode, confirmed, previewId, ...d } = o
  const dir = join(dataRoot(), 'tmp')
  if (mode === 'preview') {
    if (confirmed !== undefined || previewId) throw new MailError('INVALID_INPUT')
    const id = randomUUID(),
      expires = Date.now() + lifetime
    const { preview, hash } = await compose(s, draft.parse(d), id)
    for (const f of readdirSync(dir)) {
      if (/^preview-[a-f0-9-]{36}$/.test(f)) {
        try {
          if (Date.now() - statSync(join(dir, f)).mtimeMs > lifetime) rmSync(join(dir, f))
        } catch {}
      }
    }
    const payload = Buffer.from(JSON.stringify({ id, expires, version: VERSION, d, hash }))
    writeFileSync(join(dir, 'preview-' + id), protectPreview(payload), { flag: 'wx' })
    return { mode, previewId: id, expires: new Date(expires).toISOString(), ...preview }
  }
  if (
    !previewId ||
    confirmed !== true ||
    keys.some((k) => !['mode', 'confirmed', 'previewId'].includes(k))
  )
    throw new MailError('EXPLICIT_CONFIRMATION_REQUIRED')
  const path = join(dir, 'preview-' + previewId)
  const claim = path + '.submission'
  if (existsSync(claim)) {
    try {
      const prior = JSON.parse(readFileSync(claim, 'utf8'))
      if ((prior.mode ?? 'submit') !== mode)
        return { complete: false, code: 'PREVIEW_ALREADY_USED', replayed: true }
      return { ...prior, replayed: true }
    } catch {
      return { delivery: 'unknown', complete: false, replayed: true }
    }
  }
  if (!existsSync(path)) throw new MailError('PREVIEW_EXPIRED')
  const saved = JSON.parse(unprotectPreview(readFileSync(path)).toString())
  if (saved.id !== previewId || saved.expires <= Date.now() || saved.version !== VERSION)
    throw new MailError('PREVIEW_EXPIRED')
  const { a, preview: m, hash, files } = await compose(s, draft.parse(saved.d), previewId)
  if (hash !== saved.hash) throw new MailError('PREVIEW_CHANGED')
  const message: import('nodemailer').SendMailOptions = {
    from: m.from,
    to: m.to,
    cc: m.cc,
    bcc: m.bcc,
    subject: m.subject,
    text: m.text,
    html: m.html,
    messageId: m.messageId,
    inReplyTo: m.inReplyTo,
    references: m.references.length ? m.references : undefined,
    attachments: files.map((f) => ({
      filename: f.name,
      content: f.content,
      cid: f.cid,
      contentDisposition: f.cid ? 'inline' : 'attachment',
    })),
  }
  if (mode === 'draft') {
    const c = connection(a)
    let attempted = false
    try {
      await c.connect()
      const folder = special(await c.list(), 'Drafts')
      const stream = createTransport({ streamTransport: true, buffer: true, newline: 'windows' })
      const mime = await stream.sendMail(message)
      if (!Buffer.isBuffer(mime.message)) throw new MailError('INVALID_MIME')
      if (saved.expires <= Date.now()) throw new MailError('PREVIEW_EXPIRED')
      writeFileSync(claim, JSON.stringify({ mode, complete: false, draft: 'unknown' }), {
        flag: 'wx',
        flush: true,
      })
      attempted = true
      const appended = await c.append(folder, mime.message, ['\\Draft', '\\Seen'])
      if (!appended) throw new MailError('DRAFT_UNVERIFIED')
      const result = {
        mode,
        complete: true,
        draft: 'saved',
        folder,
        messageId: m.messageId,
        uid: appended.uid,
      }
      writeFileSync(claim, JSON.stringify(result), { flush: true })
      rmSync(path, { force: true })
      return result
    } catch (e) {
      if (attempted) return { mode, complete: false, draft: 'unknown' }
      throw e
    } finally {
      c.close()
    }
  }
  if (saved.expires <= Date.now()) throw new MailError('PREVIEW_EXPIRED')
  const transport = smtpTransport(a)
  const recipients = [...m.to, ...m.cc, ...m.bcc]
  const initial = {
    messageId: m.messageId,
    delivery: 'unknown',
    unknown: recipients,
    complete: false,
    sentCopy: 'unverified',
  }
  try {
    writeFileSync(claim, JSON.stringify(initial), { flag: 'wx', flush: true })
  } catch {
    throw new MailError('SUBMISSION_LOCKED_DO_NOT_RETRY')
  }
  let result: Record<string, unknown> = initial
  try {
    const info = await transport.sendMail(message)
    const complete = !info.rejected.length
    result = {
      messageId: m.messageId,
      delivery: complete ? 'accepted' : 'partial',
      ...smtpReply(info.response),
      ...refusalDetails(info),
      accepted: info.accepted,
      rejected: info.rejected,
      complete,
      sentCopy: await sentCopy(a, m.messageId),
    }
  } catch (error) {
    const e = error as SmtpFailure
    if (
      e.code !== 'EAUTH' &&
      e.code !== 'ETLS' &&
      e.command !== 'STARTTLS' &&
      ((e.responseCode && e.responseCode >= 400 && e.command !== 'CONN') || e.code === 'EENVELOPE')
    )
      result = {
        messageId: m.messageId,
        delivery: 'rejected',
        rejected: recipients,
        complete: false,
        sentCopy: 'not_applicable',
        ...smtpReply(e.response, e.responseCode),
        ...refusalDetails(e),
      }
    else if (e.code === 'EAUTH' || e.code === 'ETLS' || e.command === 'STARTTLS')
      result = {
        messageId: m.messageId,
        delivery: 'not_submitted',
        smtpCode: e.responseCode,
        notSubmitted: recipients,
        complete: false,
        sentCopy: 'not_applicable',
      }
  } finally {
    transport.close()
  }
  try {
    writeFileSync(claim, JSON.stringify(result), { flush: true })
    rmSync(path, { force: true })
  } catch {
    result.journalWarning = true
  }
  return result
}
