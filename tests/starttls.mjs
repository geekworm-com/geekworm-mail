import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { createSecureContext, TLSSocket } from 'node:tls'
import { promisify } from 'node:util'

export async function testStartTLS({ root, env, exe, prefix, ca, directPort }) {
  const dir = join(root, 'starttls')
  mkdirSync(dir)
  const app = join(dir, prefix.length ? 'mail.cjs' : 'mail.exe')
  copyFileSync(prefix[0] ?? exe, app)
  const file = join(dir, 'config.ini')
  const local = { ...env, LOCALAPPDATA: dir }
  const login = async (...args) => {
    const options = { env: local, cwd: root, timeout: 20000 }
    const r = await promisify(execFile)(
      prefix.length ? exe : app,
      [...(prefix.length ? [app] : []), ...args],
      options,
    ).catch((e) => {
      if (e.code !== 1) throw e
      return e
    })
    assert(!(r.stdout + r.stderr).includes('synthetic-password'))
    return JSON.parse(r.stdout)
  }
  let refuse = false
  const auth = []
  const secureContext = createSecureContext({
    key: readFileSync(join(root, 'key.pem')),
    cert: readFileSync(ca),
  })
  async function listen(imap) {
    const server = createServer((socket) => {
      const send = (line) => socket.write(line + '\r\n')
      const cap = 'IMAP4rev1 STARTTLS'
      send(imap ? '* OK [CAPABILITY ' + cap + '] ready' : '220 local')
      function handle(s) {
        s.on('error', () => {})
        const reader = createInterface({ input: s, terminal: false })
        reader.on('line', (line) => {
          const [tag, verb] = line.split(' ')
          const cmd = imap ? verb : tag
          if (cmd === 'STARTTLS') {
            if (refuse) return send(imap ? tag + ' NO unavailable' : '454 unavailable')
            reader.close()
            send(imap ? tag + ' OK start' : '220 go')
            socket = new TLSSocket(s, { isServer: true, secureContext })
            handle(socket)
            return
          }
          if (cmd === 'LOGIN' || cmd === 'AUTH') {
            auth.push([cmd, !!s.encrypted])
            return send(imap ? tag + ' OK [CAPABILITY IMAP4rev1] logged in' : '235 authenticated')
          }
          if (cmd === 'EHLO')
            return send(
              s.encrypted
                ? '250-local\r\n250 AUTH PLAIN'
                : '250-local\r\n250-STARTTLS\r\n250 AUTH PLAIN',
            )
          if (cmd === 'QUIT') return s.end('221 bye\r\n')
          if (cmd === 'CAPABILITY') send('* CAPABILITY ' + (s.encrypted ? 'IMAP4rev1' : cap))
          if (cmd === 'LIST') send('* LIST (\\HasNoChildren) "/" ""')
          send(imap ? tag + ' OK done' : '250 ok')
        })
      }
      handle(socket)
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    return server
  }
  const imap = await listen(true),
    smtp = await listen(false)
  const config =
    '[mail]\nemail=user@example.invalid\npassword=synthetic-password\n' +
    '[imap]\nhost=127.0.0.1\nport=' +
    imap.address().port +
    '\nsecurity=STARTTLS\n' +
    '[smtp]\nhost=127.0.0.1\nport=' +
    smtp.address().port +
    '\nsecurity=starttls\n'
  try {
    for (const invalid of [
      config.replace('STARTTLS', 'plain'),
      config.replace('port=', 'port=0\nport='),
      config.replace('host=127.0.0.1', 'host='),
    ]) {
      writeFileSync(file, invalid)
      assert.equal((await login('--accounts')).code, 'INVALID_INI')
    }
    writeFileSync(file, config)
    const result = await login('--check', '--json')
    assert.equal(result.status, 'ok', JSON.stringify(result))
    assert.deepEqual(auth.sort(), [
      ['AUTH', true],
      ['LOGIN', true],
    ])
    const clean = readFileSync(file, 'utf8')
    assert(!clean.includes('synthetic-password'))
    assert.equal(clean.match(/security = starttls/g)?.length, 2)
    auth.length = 0
    refuse = true
    const rejected = await login('--check', '--json')
    assert.equal(rejected.data.imap, 'TLS_FAILED')
    assert.equal(rejected.data.smtp, 'TLS_FAILED')
    refuse = false
    delete local.NODE_EXTRA_CA_CERTS
    const invalidCert = await login('--check', '--json')
    assert.notEqual(invalidCert.data.imap, 'OK')
    assert.notEqual(invalidCert.data.smtp, 'OK')
    assert.equal(auth.length, 0)
    local.NODE_EXTRA_CA_CERTS = ca
    writeFileSync(file, clean.replace('starttls', 'ssl'))
    assert.equal((await login('--check', '--json')).code, 'INI_SERVER_MISMATCH')
    writeFileSync(
      file,
      config.replace('STARTTLS', 'ssl').replace('port=' + imap.address().port, 'port=' + directPort),
    )
    assert.equal((await login('--check', '--json')).status, 'ok')
    assert.deepEqual(auth, [['AUTH', true]])
    console.log(
      'PASS custom INI, mandatory STARTTLS, refusal, untrusted TLS, mixed TLS and credential rebinding',
    )
  } finally {
    imap.close()
    smtp.close()
  }
}
