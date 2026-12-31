import { parse as parseHtml, type DefaultTreeAdapterTypes as DOM } from 'parse5'
import { simpleParser, type AddressObject } from 'mailparser'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { address, MailError } from './model'
import { media } from './media'
import type { Store } from './store'

type Original = ReturnType<Store['resolve']>['row']
const escape = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const blocks = new Set(
  'div p blockquote pre ul ol li h1 h2 h3 h4 h5 h6 tr table section article header footer address'.split(
    ' ',
  ),
)
const allowed = new Set([
  ...blocks,
  ...'br hr span b i u em strong s sub sup code small a thead tbody tfoot td th caption'.split(' '),
])
const skip = new Set(
  'head style script template iframe object embed svg math noscript title textarea button select'.split(
    ' ',
  ),
)
function attr(el: DOM.Element, name: string) {
  return el.attrs.find((a) => a.name === name)?.value.trim() ?? ''
}

// Rebuild untrusted quotations from a small set of tags. Never serialize incoming attributes.
function render(input: string, image?: (src: string, alt: string) => string) {
  const html: string[] = [],
    text: string[] = []
  function walk(n: DOM.Node, depth: number, pre = false) {
    if (depth > 160) throw new MailError('QUOTE_TOO_DEEP')
    if (n.nodeName === '#text' && 'value' in n) {
      html.push(escape(n.value))
      text.push(pre ? n.value : n.value.replace(/\s+/g, ' '))
      return
    }
    if (!('childNodes' in n)) return
    const tag = 'tagName' in n ? n.tagName : ''
    if (skip.has(tag) || ('namespaceURI' in n && n.namespaceURI !== 'http://www.w3.org/1999/xhtml'))
      return
    if (tag === 'img' && 'attrs' in n) {
      const alt = attr(n, 'alt') || 'image'
      text.push('[' + alt + ']')
      if (image) html.push(image(attr(n, 'src'), alt))
      return
    }
    const block = blocks.has(tag)
    if (block || tag === 'br' || tag === 'hr') text.push('\n')
    if (tag === 'li') text.push('• ')
    let attrs = '',
      link = ''
    if ('attrs' in n) {
      if (tag === 'a') {
        const url = attr(n, 'href')
        if (/^(https?:\/\/|mailto:|tel:)/i.test(url) && !/[\s\x00-\x1f]/.test(url)) {
          link = url
          attrs = ' href="' + escape(url) + '"'
        }
      }
      if (tag === 'td' || tag === 'th') {
        for (const key of ['colspan', 'rowspan']) {
          const value = attr(n, key)
          if (/^[1-9]\d{0,2}$/.test(value)) attrs += ' ' + key + '="' + value + '"'
        }
      }
    }
    if (allowed.has(tag)) html.push('<' + tag + attrs + '>')
    const start = text.length
    for (const child of n.childNodes) walk(child, depth + 1, pre || tag === 'pre')
    if (link && text.slice(start).join('').trim() !== link.replace(/^(mailto|tel):/i, ''))
      text.push(' <' + link + '>')
    if (tag === 'td' || tag === 'th') text.push('\t')
    if (block) text.push('\n')
    if (allowed.has(tag) && tag !== 'br' && tag !== 'hr') html.push('</' + tag + '>')
  }
  walk(parseHtml(input), 0)
  return {
    html: html.join(''),
    text: text
      .join('')
      .replace(/\u00a0/g, ' ')
      .split('\n')
      .map((line) => line.trimEnd())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
  }
}

export function plainAlternative(html: string) {
  return render(html).text || '[HTML message]'
}

const MiB = 1024 * 1024
const extensions: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
}
function imageType(b: Buffer) {
  if (b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png'
  if (b.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg'
  if (/^GIF8[79]a$/.test(b.subarray(0, 6).toString())) return 'image/gif'
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP')
    return 'image/webp'
}
function dateLabel(value: string) {
  const d = new Date(value)
  if (!Number.isFinite(d.valueOf())) return value
  return new Date(d.valueOf() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16)
    .replace('T', ' ')
}
export async function originalQuote(
  s: Store,
  ref: string,
  r: Original,
  id: string,
  rich: boolean,
  warnings: string[],
  forward = false,
) {
  const header = await simpleParser(String(r.headers) + '\r\n\r\n', { skipTextToHtml: true })
  const fields: string[] = [],
    lines: string[] = []
  function field(label: string, fallback: string, addresses?: AddressObject | AddressObject[]) {
    const entries = [addresses ?? []].flat().flatMap((x) => x.value)
    const plain: string[] = [],
      links: string[] = []
    for (const entry of entries) {
      const email = entry.address || ''
      const value = entry.name && email ? entry.name + ' <' + email + '>' : email || entry.name
      if (!value) continue
      plain.push(value)
      links.push(
        address.safeParse(email).success
          ? '<a href="mailto:' + escape(email) + '">' + escape(value) + '</a>'
          : escape(value),
      )
    }
    if (!plain.length && !fallback) return
    lines.push(label + ': ' + (plain.join(', ') || fallback))
    fields.push('<div><b>' + label + ':</b>&nbsp;' + (links.join(', ') || escape(fallback)) + '</div>')
  }
  field('From', String(r.from_addr), header.from)
  field('Date', dateLabel(String(r.sent_at || r.received_at)))
  field('To', String(r.to_addr), header.to)
  field('Cc', String(r.cc), header.cc)
  field('Subject', String(r.subject))
  const images: {
    name: string
    cid: string
    sha256: string
    size: number
    content: Buffer<ArrayBuffer>
  }[] = []
  const parts = s.db
    .prepare('SELECT part,cid,mime,size FROM attachments WHERE message_row=? AND cid IS NOT NULL')
    .all(r.id)
  const requests = new Map<string, string>()
  const flags = new Set<string>()
  let omitted = 0
  const raw = String(r.html)
  const source = String(r.body)
  function placeholder(reason: string) {
    flags.add(reason)
    omitted++
    return '[image omitted]'
  }
  const rendered = raw.trim()
    ? render(
        raw,
        rich
          ? (src, alt) => {
              if (!/^cid:/i.test(src)) return placeholder('QUOTE_EXTERNAL_IMAGE_OMITTED')
              let key = src.slice(4)
              try {
                key = decodeURIComponent(key)
              } catch {
                /* Use literal CID. */
              }
              if (!requests.has(key)) {
                if (requests.size >= 12) return placeholder('QUOTE_IMAGE_LIMIT')
                requests.set(key, 'quote-' + id + '-' + requests.size + '@inline')
              }
              return '<img src="cid:' + requests.get(key) + '" alt="' + escape(alt) + '">'
            }
          : undefined,
      )
    : undefined
  let content = rendered?.html ?? ''
  let total = 0
  for (const [key, cid] of requests) {
    const matches = parts.filter((a) => String(a.cid).replace(/^<|>$/g, '') === key)
    const part = matches[0]
    let error = 'QUOTE_IMAGE_UNAVAILABLE'
    if (matches.length === 1 && key && Object.hasOwn(extensions, String(part.mime))) {
      if (part.size === null || Number(part.size) > 7 * MiB || total >= 10 * MiB)
        error = 'QUOTE_IMAGE_LIMIT'
      else {
        try {
          const item = await media(s, { ref, part: String(part.part) })
          if (item.size > 5 * MiB || total + item.size > 10 * MiB) error = 'QUOTE_IMAGE_LIMIT'
          else {
            const data = readFileSync(item.path)
            if (
              data.length === item.size &&
              imageType(data) === part.mime &&
              createHash('sha256').update(data).digest('hex') === item.sha256
            ) {
              images.push({
                name: 'quoted-' + (images.length + 1) + '.' + extensions[String(part.mime)],
                cid,
                sha256: item.sha256,
                size: item.size,
                content: data,
              })
              total += item.size
              continue
            }
          }
        } catch {
          /* A missing image must be visible in preview, never silently dropped. */
        }
      }
    }
    content = content.replaceAll(
      new RegExp('<img src="cid:' + cid + '" alt="[^"]*">', 'g'),
      placeholder(error),
    )
  }
  for (const f of flags) warnings.push(f)
  const body = (rich ? rendered?.text || source : source || rendered?.text) ?? ''
  if (!body.trim() && !forward) throw new MailError('QUOTE_BODY_MISSING')
  if (!rendered?.text && !images.length)
    content = '<div>' + escape(body).replace(/\r\n?|\n/g, '<br>') + '</div>'
  const html =
    '<blockquote style="margin:12px 0 0 0.5em"><div style="border-top:1pt solid #B5C4DF;padding-top:3pt"><div style="padding:8px;background:#efefef;color:#000;font:12px Tahoma,sans-serif">' +
    fields.join('') +
    '</div></div>' +
    content +
    '</blockquote>'
  const text = lines.join('\n') + '\n\n' + body.replace(/^/gm, '> ')
  return { html, text, images, omitted }
}
