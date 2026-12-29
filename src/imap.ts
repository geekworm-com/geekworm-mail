import { ImapFlow, FetchMessageObject, MessageStructureObject } from 'imapflow'
import { simpleParser, AddressObject } from 'mailparser'
import { MailError, Message, message, Config } from './model'
import type { Account } from './store'
import { readSecret } from './local'

export function connection(owner: Account, supplied?: string) {
  const { imap } = JSON.parse(owner.settings) as Config
  const secret = supplied ? Buffer.from(supplied) : readSecret(owner)
  try {
    const client = new ImapFlow({
      host: imap.host,
      port: imap.port,
      secure: imap.security !== 'starttls',
      doSTARTTLS: imap.security === 'starttls',
      tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
      auth: { user: owner.address, pass: secret.toString('utf8') },
      logger: false,
      disableAutoIdle: true,
      disableBinary: true,
      disableCompression: true,
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 30000,
    })
    // A disconnected socket also rejects the pending IMAP request.
    client.on('error', () => client.close())
    return client
  } finally {
    secret.fill(0)
  }
}

export function flagsOf(item: FetchMessageObject) {
  if (!item.flags) throw new MailError('FLAGS_MISSING')
  return { uid: item.uid, seen: item.flags.has('\\Seen'), flagged: item.flags.has('\\Flagged') }
}
const addresses = (a?: AddressObject | AddressObject[]) =>
  [a ?? []]
    .flat()
    .map((o) => o.text)
    .join(', ')
function splitParts(root: MessageStructureObject) {
  const attachments: Message['attachments'] = []
  const texts: Array<{ part: string; node: MessageStructureObject }> = []
  function walk(n: MessageStructureObject) {
    const name = n.dispositionParameters?.filename || n.parameters?.name || ''
    const type = n.type.toLowerCase()
    const part = n.part || '1'
    const file = n.disposition?.toLowerCase() === 'attachment' || !!name
    if (!file && type.startsWith('multipart/')) {
      if (!n.childNodes?.length) throw new MailError('BODY_STRUCTURE_MISSING')
      n.childNodes.forEach(walk)
    } else if (!file && (type === 'text/plain' || type === 'text/html')) {
      if (!/^\d+(\.\d+)*$/.test(part)) throw new MailError('BAD_PART')
      texts.push({ part, node: n })
    } else {
      attachments.push({ part, name, mime: type, cid: n.id ?? null, size: n.size ?? null })
    }
  }
  walk(root)
  return { attachments, texts }
}

export async function readMessage(
  client: ImapFlow,
  folder: string,
  uidValidity: number,
  item: FetchMessageObject,
) {
  if (!item.headers || !item.bodyStructure || !item.internalDate)
    throw new MailError('INCOMPLETE_METADATA')
  const { texts, attachments } = splitParts(item.bodyStructure)
  const raw = item.headers.toString('utf8')
  // Parse only the header block. Never fall back to fetching the entire MIME tree.
  const header = await simpleParser(Buffer.concat([item.headers, Buffer.from('\r\n\r\n')]), {
    skipTextToHtml: true,
  })
  const sender = header.headers.get('sender')
  const plain: string[] = [],
    html: string[] = [],
    fallback: string[] = []
  if (texts.length) {
    const bytes = 8 * 1024 * 1024
    if (texts.length > 64 || texts.reduce((sum, t) => sum + (t.node.size ?? 0), 0) > bytes)
      throw new MailError('BODY_TOO_LARGE')
    const parts = await client.fetchOne(
      String(item.uid),
      { uid: true, bodyParts: texts.map((t) => t.part) },
      { uid: true },
    )
    if (!parts || parts.uid !== item.uid) throw new MailError('BODY_MISSING')
    for (const { part, node } of texts) {
      const body = parts.bodyParts?.get(part)
      if (!body || body.length > bytes || (node.size && !body.length))
        throw new MailError('BODY_MISSING')
      const charset = (node.parameters?.charset || 'utf-8').replace(/[^a-zA-Z0-9._-]/g, '')
      const encoding = (node.encoding || '7bit').replace(/[^a-zA-Z0-9-]/g, '')
      const meta =
        'Content-Type: ' +
        node.type.toLowerCase() +
        '; charset="' +
        charset +
        '"\r\nContent-Transfer-Encoding: ' +
        encoding +
        '\r\n\r\n'
      const decoded = await simpleParser(Buffer.concat([Buffer.from(meta), body]), {
        skipTextToHtml: true,
        skipImageLinks: true,
      })
      if (node.type.toLowerCase() === 'text/html') {
        html.push(decoded.html || '')
        fallback.push(decoded.text || '')
      } else plain.push(decoded.text || '')
    }
  }
  const date = header.date
  const rawId = header.headerLines.filter((h) => h.key === 'message-id')
  return message.parse({
    ...flagsOf(item),
    folder,
    uidValidity,
    headers: raw,
    receivedAt: new Date(item.internalDate).toISOString(),
    sentAt: date && Number.isFinite(date.valueOf()) ? date.toISOString() : null,
    messageId: rawId.length === 1 ? rawId[0].line.replace(/^message-id:\s*/i, '').trim() : '',
    from: header.from?.value.map((x) => x.address || x.name).join(', ') || '',
    sender:
      typeof sender === 'string'
        ? sender
        : sender && typeof sender === 'object' && 'text' in sender
          ? sender.text
          : '',
    to: addresses(header.to),
    cc: addresses(header.cc),
    replyTo: addresses(header.replyTo),
    subject: header.subject,
    references: [header.references ?? []].flat().join(' '),
    inReplyTo: header.inReplyTo,
    body: plain.join('\n') || fallback.join('\n'),
    html: html.join('\n'),
    attachments,
  })
}
