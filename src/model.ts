import { createHash } from 'node:crypto'
import { z } from 'zod'

export class MailError extends Error {}
export const address = z
  .string()
  .trim()
  .email()
  .transform((s) => s.toLowerCase())
export const server = z
  .object({
    host: z.string().regex(/^[a-zA-Z0-9.-]+$/),
    port: z.number().int().min(1).max(65535),
    security: z.enum(['ssl', 'starttls']).optional(),
  })
  .strict()
  // Keep legacy implicit TLS settings byte-compatible with the DPAPI credential binding.
  .transform(({ host, port, security }) =>
    security === 'starttls' ? { host, port, security } : { host, port },
  )
const folders = z.array(z.string().min(1)).optional()
export const configuration = z
  .array(
    z
      .object({
        address,
        name: z.string().default(''),
        default: z.boolean().default(false),
        imap: server,
        smtp: server,
        aliases: z.array(address).default([]),
        cc: z.array(address).default([]),
        include: folders,
        exclude: folders,
        historyDays: z.number().int().positive().max(36500).default(365),
        deletedRetentionDays: z.number().int().positive().max(36500).optional(),
      })
      .strict(),
  )
  .min(1)
  .refine(
    (a) => new Set(a.map((x) => x.address)).size === a.length && a.filter((x) => x.default).length <= 1,
  )
export type Config = z.output<typeof configuration>[number]

const positive = z.number().int().positive().max(4294967295)
const part = z
  .object({
    part: z.string().min(1),
    name: z.string().default(''),
    size: z.number().int().nonnegative().nullable().default(null),
    mime: z.string().default('application/octet-stream'),
    cid: z.string().nullable().default(null),
  })
  .strict()
const text = z.string().default('')
// Input is decoded by the MIME layer. body includes quotes and HTML-only text fallback.
export const message = z
  .object({
    folder: z.string().min(1),
    uid: positive,
    uidValidity: positive,
    messageId: text,
    from: text,
    sender: text,
    to: text,
    cc: text,
    replyTo: text,
    subject: text,
    body: text,
    html: text,
    headers: text,
    inReplyTo: text,
    references: text,
    sentAt: z.string().datetime({ offset: true }).nullable().default(null),
    receivedAt: z.string().datetime({ offset: true }),
    seen: z.boolean().default(false),
    flagged: z.boolean().default(false),
    labels:z.array(z.string()).default([]),
    attachments: z.array(part).default([]),
  })
  .strict()
export type Message = z.output<typeof message>
const normalize = (s: string) => s.normalize('NFC').replace(/\r\n?/g, '\n')
export function mailKey(m: Message) {
  const raw = m.messageId.trim()
  // Accept a single parsed msg-id. Keep original spelling, never use it as a primary key.
  const parts = /^<([^@<>]+)@([^<>]+)>$/.exec(raw)
  const atom = (value: string) =>
    value.split('.').every((s) => /^[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+$/.test(s))
  if (parts && atom(parts[1]) && (atom(parts[2]) || /^\[[\x21-\x5a\x5e-\x7e]*\]$/.test(parts[2])))
    return raw
  const files = m.attachments.map((a) => [normalize(a.name), a.size] as const)
  files.sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : (x ?? -1) - (y ?? -1)))
  const fields = [
    normalize(m.from.trim()),
    m.sentAt ? new Date(m.sentAt).toISOString() : null,
    normalize(m.subject),
    normalize(m.body),
    files,
  ]
  return 'sha256:' + createHash('sha256').update(JSON.stringify(fields)).digest('hex')
}
