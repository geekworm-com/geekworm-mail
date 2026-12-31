import { z } from 'zod'
import { createHash, randomUUID } from 'node:crypto'
import {
  createReadStream,
  createWriteStream,
  existsSync,
  linkSync,
  realpathSync,
  statSync,
  rmSync,
  lstatSync,
} from 'node:fs'
import { join, isAbsolute, dirname } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { PassThrough } from 'node:stream'
import { MessageStructureObject } from 'imapflow'
import { connection } from './imap'
import { address, MailError } from './model'
import { customRoot } from './directory'
import { attachmentCache } from '@platform/local'
import type { Store } from './store'

export const mediaSchema = z
  .object({
    account: address.optional(),
    ref: z.string().min(1),
    part: z.string().regex(/^(eml|\d+(\.\d+)*)$/),
    dir: z.string().min(1).optional(),
  })
  .strict()
function safe(name: string) {
  const cleaned = name
    .replace(/[\x00-\x1f<>:"/\\|?*]/g, '_')
    .slice(0, 180)
    .replace(/[. ]+$/, '')
  return /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i.test(cleaned)
    ? '_' + cleaned
    : cleaned || 'attachment.bin'
}
export async function hash(path: string) {
  if (!lstatSync(path).isFile()) throw new MailError('INVALID_CACHE')
  const h = createHash('sha256')
  for await (const data of createReadStream(path)) h.update(data)
  return h.digest('hex')
}
async function publish(temp: string, target: string, expected?: string) {
  try {
    linkSync(temp, target)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
    if (!expected) throw new MailError('FILE_EXISTS')
    if ((await hash(target)) !== expected) throw new MailError('CACHE_CORRUPT')
  }
}
export function find(n: MessageStructureObject, part: string): MessageStructureObject | undefined {
  if ((n.part || '1') === part && !n.type.toLowerCase().startsWith('multipart/')) return n
  for (const child of n.childNodes ?? []) {
    const r = find(child, part)
    if (r) return r
  }
}
export async function media(s: Store, o: z.output<typeof mediaSchema>) {
  const { account: a, row: r } = s.resolve(o.ref, o.account)
  const eml = o.part === 'eml'
  const att = eml
    ? undefined
    : s.db.prepare('SELECT * FROM attachments WHERE message_row=? AND part=?').get(r.id, o.part)
  if (!eml && !att) throw new MailError('PART_NOT_FOUND')
  const name = eml ? r.record_id + '.eml' : String(att!.name || 'part-' + o.part)
  const cache = eml && customRoot ? join(customRoot,'eml') : attachmentCache()
  const dir = o.dir && isAbsolute(o.dir) && existsSync(o.dir) ? realpathSync(o.dir) : undefined
  if (o.dir && (!dir || !statSync(dir).isDirectory())) throw new MailError('INVALID_DIRECTORY')
  const dest = dir ? join(dir, safe(name)) : undefined
  if (dest && (dirname(dest) !== dir || existsSync(dest))) throw new MailError('FILE_EXISTS')
  const emlPath = join(cache, String(r.record_id) + '.eml')
  let sha = eml ? (existsSync(emlPath) ? await hash(emlPath) : '') : String(att?.sha256 ?? '')
  if (sha && !/^[0-9a-f]{64}$/.test(sha)) throw new MailError('INVALID_CACHE')
  let path = eml ? emlPath : join(cache, sha)
  const cached = !!sha && existsSync(path)
  if (cached) {
    if (!eml && (await hash(path)) !== sha) throw new MailError('CACHE_CORRUPT')
  } else {
    if (r.deleted_at) throw new MailError(eml ? 'ORIGINAL_UNAVAILABLE' : 'ATTACHMENT_UNAVAILABLE')
    const c = connection(a)
    const tmp = join(cache, randomUUID() + '.tmp')
    try {
      await c.connect()
      const box = await c.mailboxOpen(String(r.folder), { readOnly: true })
      if (!box.readOnly || Number(box.uidValidity) !== r.uid_validity) throw new MailError('STALE_REF')
      const uid = String(r.uid)
      const meta = await c.fetchOne(
        uid,
        eml ? { uid: true, size: true } : { uid: true, bodyStructure: true },
        { uid: true },
      )
      if (!meta || meta.uid !== r.uid)
        throw new MailError(eml ? 'ORIGINAL_UNAVAILABLE' : 'ATTACHMENT_UNAVAILABLE')
      const node = meta.bodyStructure && find(meta.bodyStructure, o.part)
      const length = eml ? meta.size : node?.size
      if (
        length === undefined ||
        length < 0 ||
        (eml && !length) ||
        (att?.size != null && length !== att.size)
      )
        throw new MailError('INVALID_PART_SIZE')
      const encoding = node?.encoding?.toLowerCase() || 'binary'
      const decode =
        encoding === 'base64'
          ? new (require('libbase64').Decoder)()
          : encoding === 'quoted-printable'
            ? new (require('libqp').Decoder)()
            : new PassThrough()
      if (!['binary', '7bit', '8bit', 'base64', 'quoted-printable'].includes(encoding))
        throw new MailError('UNSUPPORTED_ENCODING')
      async function* chunks() {
        for (let start = 0; start < length!;) {
          const range = { start, maxLength: Math.min(512 * 1024, length! - start) }
          const item = await c.fetchOne(
            uid,
            eml ? { uid: true, source: range } : { uid: true, bodyParts: [{ key: o.part, ...range }] },
            { uid: true },
          )
          const data = item && item.uid === r.uid && (eml ? item.source : item.bodyParts?.get(o.part))
          if (!data || data.length !== range.maxLength) throw new MailError('INCOMPLETE_DOWNLOAD')
          yield data
          start += data.length
        }
      }
      const h = createHash('sha256')
      await pipeline(
        chunks(),
        decode,
        async function* (stream: AsyncIterable<Buffer>) {
          for await (const b of stream) {
            h.update(b)
            yield b
          }
        },
        createWriteStream(tmp, { flags: 'wx' }),
      )
      const digest = h.digest('hex')
      if (sha && sha !== digest) throw new MailError('CONTENT_CHANGED')
      sha = digest
      path = eml ? emlPath : join(cache, sha)
      await publish(tmp, path, sha)
      if (att)
        s.db
          .prepare('UPDATE attachments SET sha256=?,cache_path=? WHERE id=? AND message_row=?')
          .run(sha, path, att.id, r.id)
    } catch (e) {
      if (e instanceof MailError) throw e
      throw new MailError('DOWNLOAD_FAILED')
    } finally {
      c.close()
      rmSync(tmp, { force: true })
    }
  }
  if (dest) {
    const temp = join(dir!, randomUUID() + '.tmp')
    try {
      await pipeline(createReadStream(path), createWriteStream(temp, { flags: 'wx' }))
      await publish(temp, dest)
    } finally {
      rmSync(temp, { force: true })
    }
  }
  return {
    ref: o.ref,
    part: o.part,
    name,
    mime: eml ? 'message/rfc822' : att!.mime,
    cid: att?.cid,
    size: statSync(path).size,
    sha256: sha,
    cached,
    path: dest ?? path,
  }
}
