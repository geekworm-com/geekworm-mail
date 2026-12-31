import {mac, dataDir, cacheDir, config as setConfig} from './config.mjs'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { createServer } from 'node:tls'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { join, resolve } from 'node:path'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { execFileSync, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { buildSync } from 'esbuild'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

mkdirSync('build/runs', { recursive: true })
const root = mkdtempSync(resolve('build/runs/p2-'))
const bin='geekworm-mail.cjs'
copyFileSync(join('build', mac ? 'macos' : '', bin),join(root,bin))
const prefix=[join(root,bin)]
const exe=process.execPath
process.env.LOCALAPPDATA = root
if (mac) {
  process.env.HOME = root
  process.umask(0o077)
}
const ca = join(root, 'ca.pem')
const openssl = 'C:/Program Files/Git/usr/bin/openssl.exe'
execFileSync(
  existsSync(openssl) ? openssl : 'openssl',
  [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '1',
    '-subj',
    '/CN=localhost',
    '-addext',
    'subjectAltName=IP:127.0.0.1,DNS:localhost',
    '-keyout',
    'key.pem',
    '-out',
    'ca.pem',
  ],
  { cwd: root, stdio: 'pipe' },
)
const env = {
  LOCALAPPDATA: root,
  ...(mac ? { HOME: root, PATH: process.env.PATH } : {
    SystemRoot: process.env.SystemRoot,
    PATH: join(process.env.SystemRoot, 'System32'),
  }),
  TEMP: root,
  TMP: root,
  NODE_EXTRA_CA_CERTS: ca,
}
const events = []
let uidValidity = 10,
  inbox = [1, 2],
  seen = false,
  fail = '',
  sent = [],
  traffic = 0
const header =
  'From: Demo <demo@example.invalid>\r\nTo: user@example.invalid\r\nReply-To: client@example.invalid\r\nSubject: =?UTF-8?B?' +
  Buffer.from('同步 验证').toString('base64') +
  '?=\r\nMessage-ID: <test@example.invalid>\r\nDate: Tue, 21 Jan 2025 10:00:00 +0800\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="x"\r\n\r\n'
const globe = Buffer.from('eda0bcedbc90', 'hex')
const content = Buffer.concat([Buffer.from('中文 X1017 CRC '), globe]).toString('base64')
const structure =
  '(("TEXT" "PLAIN" ("CHARSET" "UTF-8") NIL NIL "BASE64" ' +
  content.length +
  ' 1 NIL NIL NIL NIL)("APPLICATION" "PDF" ("NAME" "guide.pdf") NIL NIL "BASE64" 8 NIL ("ATTACHMENT" ("FILENAME" "guide.pdf")) NIL NIL) "MIXED" ("BOUNDARY" "x") NIL NIL NIL)'
const server = createServer(
  { key: readFileSync(join(root, 'key.pem')), cert: readFileSync(ca) },
  (socket) => {
    socket.on('error', () => {})
    let folder = 'INBOX'
    const send = (line) => socket.write(line + '\r\n')
    const capability = 'IMAP4rev1'
    send('* OK [CAPABILITY ' + capability + '] test')
    createInterface({ input: socket }).on('line', (line) => {
      const [tag, verb] = line.split(' ')
      const cmd = line.slice(tag.length + 1)
      if (verb !== 'LOGIN') events.push(cmd)
      if (verb === 'CAPABILITY') send('* CAPABILITY ' + capability)
      else if (verb === 'LOGIN') return send(tag + ' OK [CAPABILITY ' + capability + '] logged in')
      else if (verb === 'LIST' || verb === 'LSUB') {
        const names = cmd.endsWith('""') ? [''] : ['INBOX', 'Sent', 'Trash', 'Junk', 'Drafts']
        for (const n of names) send('* ' + verb + ' (\\HasNoChildren) "/" "' + n + '"')
      } else if (verb === 'EXAMINE') {
        folder = cmd.includes('Sent') ? 'Sent' : 'INBOX'
        const ids = folder === 'INBOX' ? inbox : sent
        send('* FLAGS (\\Seen \\Flagged)')
        send('* ' + ids.length + ' EXISTS')
        send('* OK [UIDVALIDITY ' + (folder === 'INBOX' ? uidValidity : 80) + '] valid')
        send('* OK [UIDNEXT ' + (Math.max(0, ...ids) + 1) + '] next')
        return send(tag + ' OK [READ-ONLY] selected')
      } else if (cmd.startsWith('UID SEARCH')) {
        const ids = folder === 'INBOX' ? inbox : sent
        const results =
          fail === 'short'
            ? []
            : cmd.includes('SINCE')
              ? ids.filter((i) => (cmd.includes('2020') ? i === 1 : i !== 1))
              : ids
        send('* SEARCH' + results.map((i) => ' ' + i).join(''))
      } else if (cmd.startsWith('UID FETCH')) {
        const ids = folder === 'INBOX' ? inbox : sent
        const ranges = cmd
          .split(' ')[2]
          .split(',')
          .map((x) => x.split(':').map(Number))
        ids.forEach((uid, i) => {
          if (!ranges.some(([lo, hi = lo]) => uid >= lo && uid <= hi)) return
          let fields = 'UID ' + uid
          const eml = 'Subject: Sample\r\n\r\nhello'
          if (cmd.includes('RFC822.SIZE')) fields += ' RFC822.SIZE ' + eml.length
          if (cmd.includes('BODY.PEEK[2]'))
            fields += ' BODY[2]<0> {8}\r\n' + (uid === 3 ? 'd29ybGQ=' : 'aGVsbG8=')
          if (cmd.includes('BODY.PEEK[]')) fields += ' BODY[]<0> {' + eml.length + '}\r\n' + eml
          if (cmd.includes('FLAGS')) fields += ' FLAGS (' + (seen ? '\\Seen \\Flagged' : '') + ')'
          if (cmd.includes('BODYSTRUCTURE'))
            fields +=
              ' INTERNALDATE "21-Jan-2025 10:00:00 +0800" BODYSTRUCTURE ' +
              structure +
              ' BODY[HEADER] {' +
              header.length +
              '}\r\n' +
              header
          if (cmd.includes('BODY.PEEK[1]') && !(fail === 'body' && uid === 5))
            fields += ' BODY[1] {' + content.length + '}\r\n' + content
          send('* ' + (i + 1) + ' FETCH (' + fields + ')')
        })
      } else if (verb === 'LOGOUT') send('* BYE done')
      else if (verb !== 'NOOP') return send(tag + ' BAD unexpected')
      send(tag + ' OK done')
    })
  },
)
server.on('connection', () => traffic++)
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const email = 'user@example.invalid'
const account = {
  address: email,
  smtp: { host: '127.0.0.1', port: 1 },
  imap: { host: '127.0.0.1', port: server.address().port },
}
setConfig(root,[account])
async function cli(...args) {
  let out
  try {
    out = await promisify(execFile)(exe, [...prefix, ...args], { env, cwd: root, timeout: 20000 })
  } catch (e) {
    if (e.code !== 1 || !e.stdout) throw e
    out = e
  }
  const json = JSON.parse(out.stdout)
  assert.equal(out.code ?? 0, json.status === 'ok' ? 0 : 1)
  return json
}
buildSync({
  entryPoints: ['src/store.ts', 'src/local.ts', 'src/imap.ts'],
  outdir: 'build/p2',
  tsconfig: mac ? 'tsconfig.macos.json' : 'tsconfig.json',
  bundle: true,
  platform: 'node',
})
const { readMessage } = (await import('../build/p2/imap.js')).default
async function readPart(bytes, encoding, charset = 'UTF-8', type = 'text/plain') {
  const part = { type, encoding, parameters: { charset } }
  const item = { uid: 1, flags: new Set(), internalDate: new Date(), bodyStructure: part,
    headers: Buffer.from('From: test@example.invalid\r\nSubject: encoding') }
  const result = await readMessage({ fetchOne: async () => ({uid: 1, bodyParts: new Map([['1', bytes]])}) },
    'INBOX', 1, item)
  return type === 'text/html' ? result.html : result.body.trim()
}
const mixed = Buffer.concat([Buffer.from('中文 🚀 '), globe, Buffer.from('eda0bdedb880eda080edb080edafbfedbfbf','hex')])
assert.equal(await readPart(mixed, '8bit'), '中文 🚀 🌐😀\u{10000}\u{10ffff}')
assert.equal(await readPart(Buffer.from('<p>=ED=A0=BC=\r\n=ED=BC=90=EF=B8=8E</p>'), 'quoted-printable', 'utf8', 'text/html'), '<p>🌐︎</p>')
assert.equal(await readPart(Buffer.from('正常 🌐 ☎ �'), '8bit'), '正常 🌐 ☎ �')
const broken = Buffer.from('eda0bc20edbc90eda0bc', 'hex')
assert.equal(await readPart(broken, '8bit'), broken.toString())
const latin = Buffer.from('eda0bdedb8a1', 'hex')
assert.equal(await readPart(latin, '8bit', 'iso-8859-1'), latin.toString('latin1'))
assert.equal(await readPart(globe, '8bit', ''), globe.toString())
console.log('PASS CESU-8 pairs, mixed UTF-8, HTML soft break, malformed and other charsets')
const { Store } = (await import('../build/p2/store.js')).default
const { saveSecret } = (await import('../build/p2/local.js')).default
try {
  const config = await promisify(execFile)(exe, [...prefix, '--mcp-config'], { env, cwd: root })
  assert.deepEqual(JSON.parse(config.stdout), {
    mcpServers: { geekworm_mail: { command: exe, args: [...prefix, 'mcp'] } },
  })
  assert(!existsSync(join(dataDir(root), 'mail.sqlite')))
  assert.equal(traffic, 0)
  console.log('PASS --mcp-config absolute paths, no mail setup')
  await cli('--accounts')
  const s = new Store(),
    owner = s.account()
  saveSecret(owner, Buffer.from('synthetic-only'))
  s.close()
  await cli('sync', 'status')
  await cli('search', 'CRC')
  assert.equal(traffic, 0)
  const { testStartTLS } = await import('./starttls.mjs')
  await testStartTLS({ root, env, exe, prefix, ca, directPort: server.address().port })
  const first = await cli('sync', 'incremental')
  assert.equal(first.status, 'ok', JSON.stringify(first))
  assert.equal(first.data.added, 1)
  assert.equal(Object.keys(first.data.folders).length, 2)
  assert(events.some((c) => c.includes('SINCE')))
  const find = async () => (await cli('search', 'CRC')).data.items
  const original = (await find())[0].ref
  const get = async (ref) => (await cli('get', ref, '--raw')).data
  const mail = await get(original)
  assert.equal(mail.subject, '同步 验证')
  assert.equal(mail.body.trim(), '中文 X1017 CRC 🌐')
  assert.equal(mail.replyTo, 'client@example.invalid')
  assert.equal(mail.attachments[0].name, 'guide.pdf')
  assert.equal(mail.attachments[0].sha256, null)
  assert(!mail.seen)
  console.log('PASS TLS, initial range, special folders, cached MIME body and attachment metadata')
  const sync = (...extra) => cli('sync', 'incremental', ...extra)
  const parts = () => events.filter((c) => c.includes('BODY.PEEK[1]')).length
  const n = parts()
  seen = true
  assert.equal((await sync()).data.updated, 1)
  assert.equal(parts(), n)
  assert((await get(original)).flagged)
  assert((await get(original)).seen)
  inbox.push(3, 4)
  const limited = await sync('--limit', '1')
  assert.equal(limited.status, 'partial')
  assert.equal(limited.data.folders.INBOX.high, 2)
  assert.equal(limited.data.folders.INBOX.pending.remaining, 1)
  assert.equal((await sync()).data.added, 1)
  assert.equal(parts(), n + 2)
  assert.equal((await find()).length, 3)
  const back = await cli(
    'sync',
    'backfill',
    '--from',
    '2020-01-01',
    '--until',
    '2021-01-01',
    '--folder',
    'INBOX',
  )
  assert.equal(back.data.added, 1)
  assert.equal(back.data.folders.INBOX.high, 4)
  assert.equal(back.data.folders.INBOX.covered.length, 2)
  assert.equal((await find()).length, 4)
  assert.equal(
    (await cli('sync', 'backfill', '--from', '2021-01-01', '--until', '2020-01-01')).code,
    'INVALID_RANGE',
  )
  console.log('PASS increment, flag-only refresh, bounded resume, history coverage')
  inbox.push(5, 7)
  fail = 'body'
  const interrupted = await sync()
  assert.equal(interrupted.status, 'partial')
  assert.equal(interrupted.data.added, 1)
  assert.equal(interrupted.data.folders.INBOX.gaps[0].uid, 5)
  assert.equal(interrupted.data.folders.INBOX.high, 4)
  assert.equal(interrupted.data.folders.INBOX.error, 'BODY_MISSING')
  fail = ''
  assert.equal((await sync()).data.added, 1)
  inbox = inbox.filter((u) => u !== 2)
  fail = 'short'
  const short = await sync()
  assert.equal(short.status, 'partial')
  assert.equal(short.data.deleted, 0)
  assert.equal((await get(original)).deletedAt, null)
  fail = ''
  sent = [8]
  const moved = await sync()
  assert.equal(moved.data.deleted, 1)
  assert.equal(moved.data.added, 1)
  assert((await get(original)).deletedAt)
  assert((await get(original)).body.includes('CRC'))
  assert.equal((await cli('search', '--include-deleted', '--folder', 'INBOX')).data.items.length, 6)
  assert.equal((await cli('search', '--folder', 'INBOX')).data.items.length, 5)
  const db = new DatabaseSync(join(dataDir(root), 'mail.sqlite'))
  db.exec(
    "UPDATE messages SET deleted_at='2000-01-01T00:00:00.000Z' WHERE deleted_at IS NOT NULL; UPDATE attachments SET sha256='shared',cache_path='shared.pdf'",
  )
  mkdirSync(cacheDir(root), { recursive: true })
  const shared = join(cacheDir(root), 'shared.pdf')
  writeFileSync(shared, 'synthetic')
  assert.equal((await sync()).data.expired, 0)
  setConfig(root,[{ ...account, deletedRetentionDays: 30 }])
  assert.equal((await cli('--accounts')).status, 'ok')
  assert.equal((await sync()).data.expired, 1)
  assert.equal((await cli('get', original)).code, 'INVALID_REF')
  assert(existsSync(shared))
  assert(db.prepare("SELECT count(*) n FROM attachments WHERE sha256='shared'").get().n > 0)
  db.close()
  console.log('PASS retention disabled by default, opt-in expiry, shared attachment preserved')
  const beforeReset = (await find()).find((x) => x.folder === 'INBOX').ref
  uidValidity = 11
  inbox = [3]
  const reset = await sync()
  assert.equal(reset.data.added, 1)
  assert.equal((await get(beforeReset)).stale, true)
  assert.equal((await find()).length, 2)
  assert.notEqual((await find()).find((x) => x.folder === 'INBOX').ref, beforeReset)
  console.log('PASS incomplete body, incomplete UID list, move, soft deletion, UIDVALIDITY')
  const lock = new Store()
  assert.throws(() => lock.claim(owner), /CONFIG_CHANGED/)
  const current = lock.account()
  const tok = lock.claim(current)
  assert.equal((await sync()).code, 'SYNC_BUSY')
  lock.checkpoint(current, tok, (state) => {
    delete state.lease
  })
  lock.close()
  const client = new Client({ name: 'p2-test', version: '1' })
  const transport = new StdioClientTransport({ command: exe, args: [...prefix, 'mcp'], env, cwd: root })
  await client.connect(transport)
  try {
    const call = async (name, args) =>
      JSON.parse((await client.callTool({ name: 'mail_' + name, arguments: args })).content[0].text)
    const baseline = traffic
    const peer = new Client({ name: 'concurrent-reader', version: '1' })
    try {
      await peer.connect(new StdioClientTransport({ command: exe, args: [...prefix, 'mcp'], env, cwd: root }))
      assert.equal((await peer.listTools()).tools.length, 17)
      const [status, local, first, second] = await Promise.all([
        call('sync', { mode: 'status' }), find(), call('search', { query: 'CRC' }),
        peer.callTool({ name: 'mail_search', arguments: { query: 'CRC' } }),
      ])
      assert.equal(status.data.folders.INBOX.validity, 11)
      assert.deepEqual(first.data.items, local)
      assert.deepEqual(JSON.parse(second.content[0].text).data.items, local)
      assert.deepEqual(await call('search_local',{query:'CRC'}),first)
      assert.deepEqual(await call('stats_local',{}),await call('stats',{}))
      assert.deepEqual(await call('sync_status',{folder:'INBOX'}),await call('sync',{mode:'status',folder:'INBOX'}))
      assert.deepEqual(await call('flags_get',{action:'listLabels'}),await call('flags',{action:'listLabels'}))
      const refs=[local[0].ref]
      assert.deepEqual(await call('flags_get',{refs}),await call('flags',{action:'get',refs}))
      assert.equal(traffic, baseline)
      console.log('PASS P5 offline parity and zero IMAP connections')
      console.log('PASS CLI and two MCP sessions return identical cached results without IMAP')
    } finally {
      await peer.close()
    }
    inbox.push(6)
    const latest = await call('search', { query: 'CRC', latest: true })
    assert.equal(latest.data.sync.added, 1)
    assert.equal(latest.data.items.length, 3)
    assert.equal((await call('sync', { mode: 'incremental' })).data.added, 0)
    assert.equal((await find()).length, 3)
  } finally {
    await client.close()
  }
  assert(
    !events.some((c) =>
      /^(SELECT|CLOSE|EXPUNGE|APPEND|UID (MOVE|STORE|COPY))\b|BODY\.PEEK\[(2|)\]|BODY\[/i.test(c),
    ),
  )
  assert(!events.some((c) => /^EXAMINE.*(Trash|Drafts|Junk)/.test(c)))
  console.log('PASS account sync lock, MCP/CLI, status offline, read-only protocol trace')
  const page1 = (await cli('search', '--folder', 'INBOX', '--latest', '--limit', '1')).data
  assert.equal(page1.total, 2)
  assert(page1.nextCursor)
  inbox.push(9)
  await sync()
  const tail = (
    await cli('search', '--folder', 'INBOX', '--latest', '--limit', '1', '--cursor', page1.nextCursor)
  ).data
  assert.equal(tail.count, 1)
  assert.equal(tail.nextCursor, null)
  const fresh = await cli('search', '--folder', 'INBOX', '--latest')
  assert.equal(fresh.data.total, 1)
  assert.equal((await cli('search', '--folder', 'INBOX', '--latest')).data.total, 0)
  console.log('PASS new-list boundary survives concurrent sync and resumes without skipping arrivals')
  await (
    await import('./features.mjs')
  ).features({ root, exe, prefix, env, Store, saveSecret, cli, email, account, ca,traffic:()=>traffic })
  delete env.NODE_EXTRA_CA_CERTS
  const untrusted = await sync()
  assert.equal(untrusted.status, 'partial')
  assert.equal(untrusted.data.errors[0].code, 'TLS_FAILED')
  env.NODE_EXTRA_CA_CERTS = ca
  console.log('PASS untrusted TLS certificate rejected')
  server.close()
  const offline = await cli('search', 'CRC', '--latest')
  assert.equal(offline.status, 'partial')
  assert.equal(offline.data.items.length, 4)
  assert.equal((await cli('sync', 'status')).data.busy, false)
  assert.equal((await find()).length, 4)
  console.log('PASS offline fallback and lock release')
  await (await import('./manage.mjs')).management({ root, ca, Store, saveSecret, cli, env, exe, prefix })
} catch (e) {
  console.error(events.slice(-18))
  throw e
} finally {
  server.close()
}
