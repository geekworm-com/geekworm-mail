import { dataDir, config as setConfig } from './config.mjs'
import assert from 'node:assert/strict'
import { createServer } from 'node:tls'
import { createInterface } from 'node:readline'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { join } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

export async function management({ root, ca, Store, saveSecret, cli, env, exe, prefix }) {
  const boxes = new Map([
    ['INBOX', [41, 42]],
    ['Trash', []],
    ['Drafts', []],
  ])
  const writes = []
  let changedCredential = false
  const flags = new Set()
  const messages = new Map()
  let draftId = 10
  let next = 100,
    mime = '',
    noMove = false,
    drop = false,
    reset = false
  const srv = createServer(
    { key: readFileSync(join(root, 'key.pem')), cert: readFileSync(ca) },
    (socket) => {
      socket.on('error', () => {})
      const send = (s) => socket.write(s + '\r\n')
      let selected, appending, bytes
      const cap = 'IMAP4rev1 UIDPLUS' + (noMove ? '' : ' MOVE')
      send('* OK [CAPABILITY ' + cap + '] hello')
      createInterface({ input: socket }).on('line', (line) => {
        if (appending) {
          mime += line + '\r\n'
          if (Buffer.byteLength(mime) >= bytes + 2) {
            boxes.get('Drafts').push(++draftId)
            messages.set(draftId, mime)
            send(appending + ' OK [APPENDUID 9 ' + draftId + '] saved')
            appending = null
          }
          return
        }
        const [tag, verb, ...args] = line.split(' ')
        const clean = (x) => x.replaceAll('"', '')
        if (verb === 'CAPABILITY') send('* CAPABILITY ' + cap)
        else if (verb === 'LOGIN') {
          changedCredential = line.includes('rotated-test-only')
          return send(tag + ' OK [CAPABILITY ' + cap + '] hi')
        } else if (['LIST', 'LSUB'].includes(verb)) {
          for (const key of line.endsWith('""') ? [''] : boxes.keys())
            send('* ' + verb + ' (\\HasNoChildren) "/" "' + key + '"')
        } else if (verb === 'SELECT' || verb === 'EXAMINE') {
          selected = boxes.get(clean(args.join(' ')))
          send('* FLAGS (\\Seen \\Deleted)')
          send('* ' + selected.length + ' EXISTS')
          send('* OK [UIDVALIDITY ' + (reset ? 10 : 9) + '] valid')
          return send(tag + (verb === 'SELECT' ? ' OK [READ-WRITE] ok' : ' OK [READ-ONLY] ok'))
        } else if (verb === 'UID' && args[0] === 'STORE') {
          const value = line.match(/\(([^()]+)\)$/)[1]
          if (args[2].startsWith('+')) flags.add(value)
          else flags.delete(value)
        } else if (verb === 'FETCH') {
          selected.forEach((uid, i) => send('* ' + (i + 1) + ' FETCH (UID ' + uid + ' FLAGS ())'))
        } else if (verb === 'UID' && args[0] === 'FETCH') {
          const pos = selected.indexOf(Number(args[1]))
          const raw = messages.get(Number(args[1]))
          if (pos >= 0 && raw)
            send(
              '* ' +
                (pos + 1) +
                ' FETCH (UID ' +
                args[1] +
                ' FLAGS (\\Draft) BODY[] {' +
                Buffer.byteLength(raw) +
                '}\r\n' +
                raw +
                ')',
            )
          else if (pos >= 0)
            send('* ' + (pos + 1) + ' FETCH (UID ' + args[1] + ' FLAGS (' + [...flags].join(' ') + '))')
        } else if (verb === 'UID' && args[0] === 'MOVE') {
          writes.push(line)
          if (drop) return socket.destroy()
          const pos = selected.indexOf(Number(args[1]))
          assert(pos >= 0)
          selected.splice(pos, 1)
          boxes.get(clean(args.slice(2).join(' '))).push(++next)
          send('* ' + (pos + 1) + ' EXPUNGE')
          return send(tag + ' OK [COPYUID 9 ' + args[1] + ' ' + next + '] moved')
        } else if (verb === 'CREATE') {
          writes.push(line)
          boxes.set(clean(args.join(' ')), [])
        } else if (verb === 'RENAME') {
          writes.push(line)
          const [old, target] = args.map(clean)
          boxes.set(target, boxes.get(old))
          boxes.delete(old)
        } else if (verb === 'APPEND') {
          writes.push(line)
          assert.match(line, /Drafts.*\\Draft/i)
          mime = ''
          appending = tag
          bytes = Number(line.match(/\{(\d+)\}/)[1])
          return send('+ go')
        } else if (!['SUBSCRIBE', 'LOGOUT', 'NOOP'].includes(verb)) return send(tag + ' BAD unsupported')
        send(tag + ' OK done')
      })
    },
  )
  srv.listen(0, '127.0.0.1')
  await once(srv, 'listening')
  let smtpConnections = 0
  let smtpMode = 'ok'
  const smtp = createServer(
    { key: readFileSync(join(root, 'key.pem')), cert: readFileSync(ca) },
    (socket) => {
      smtpConnections++
      socket.on('error', () => {})
      const say = (line) => socket.write(line + '\r\n')
      say('220 local')
      let data = false
      createInterface({ input: socket }).on('line', (line) => {
        if (data) {
          if (line !== '.') return
          if (smtpMode === 'drop') return socket.destroy()
          data = false
          return say('250 queued')
        }
        if (line.startsWith('EHLO')) return say('250-local\r\n250 AUTH PLAIN')
        if (line.startsWith('AUTH')) return say('235 ok')
        if (line.startsWith('RCPT') && line.includes('reject@')) return say('550 rejected')
        if (line === 'DATA') {
          data = true
          return say('354 send')
        }
        if (line === 'QUIT') return socket.end('221 bye\r\n')
        say('250 ok')
      })
    },
  )
  smtp.listen(0, '127.0.0.1')
  await once(smtp, 'listening')
  const db = new Store()
  const address = 'management@example.invalid'
  const client = new Client({ name: 'management', version: '1' })
  try {
    db.configure([
      {
        address,
        imap: { host: '127.0.0.1', port: srv.address().port },
        smtp: { host: '127.0.0.1', port: smtp.address().port },
      },
    ])
    setConfig(root, db.accounts())
    saveSecret(db.account(), Buffer.from('mock-only'))
    const refs = [41, 42].map((uid) =>
      db.ingest(address, {
        uid,
        uidValidity: 9,
        folder: 'INBOX',
        receivedAt: new Date().toISOString(),
        from: 'test@example.invalid',
        subject: 'case ' + uid,
        body: '正文123',
        messageId: '<' + uid + '@example.invalid>',
      }),
    )
    await client.connect(
      new StdioClientTransport({ command: exe, args: [...prefix, 'mcp'], env, cwd: root }),
    )
    const call = async (name, args) =>
      JSON.parse((await client.callTool({ name: 'mail_' + name, arguments: args })).content[0].text)
    const ok = (r) => {
      assert.equal(r.status, 'ok', JSON.stringify(r))
      return r.data
    }
    const submit = (op, id) => call(op, { mode: 'submit', confirmed: true, previewId: id })
    assert.equal(ok(await cli('get', refs[0], '--max-chars', '2')).body, '正文')
    assert.equal(ok(await call('get', { ref: refs[0], offset: 2 })).body, '123')
    assert.equal(ok(await cli('folder', 'list')).folders.length, 3)
    for (const action of ['markRead', 'star', 'addLabel', 'removeLabel', 'unstar', 'markUnread']) {
      const extra = action.endsWith('Label') ? { label: 'pending' } : {}
      const plan = ok(await call('flags', { action, refs, ...extra }))
      const result = ok(await cli('flags', '--submit', plan.previewId, '--confirmed'))
      assert.equal(result.results.length, 2)
      if (action === 'addLabel') {
        assert.deepEqual(ok(await cli('flags', 'listLabels')).labels, ['pending'])
        assert.equal(
          ok(await cli('search', '--label', 'pending', '--read', '--flagged')).items.length,
          2,
        )
        assert.equal(ok(await call('stats', { groupBy: 'label' })).groups.pending, 2)
        assert.deepEqual(ok(await call('flags', { action: 'get', refs })).items[0].labels, ['pending'])
      }
    }
    assert.equal(ok(await cli('stats', '--group-by', 'domain')).groups['example.invalid'], 2)
    const forward = ok(
      await call('send', { action: 'forward', ref: refs[0], to: ['user@example.invalid'] }),
    )
    assert.equal(forward.subject, 'Fwd: case 41')
    assert.match(forward.text, /正文123/)
    assert.deepEqual(forward.to, ['user@example.invalid'])
    assert(!forward.inReplyTo)
    const rotate = spawnSync(
      exe,
      [...prefix, 'account', 'set-password', '--account', address, '--stdin'],
      { env, cwd: root, input: JSON.stringify({ password: 'rotated-test-only' }), encoding: 'utf8' },
    )
    assert.equal(rotate.status, 0)
    assert(!rotate.stdout.includes('rotated-test-only'))
    assert(!changedCredential)
    ok(await call('folder', { action: 'list' }))
    assert(changedCredential)
    console.log('PASS credential rotation through CLI used by next call in existing MCP session')
    const create = ok(await cli('folder', 'create', '--destination', 'Cases'))
    assert.equal(writes.length, 0)
    assert.equal((await cli('folder', '--submit', create.previewId)).status, 'error')
    const actionFile = join(dataDir(root), 'tmp', 'action-' + create.previewId)
    const original = readFileSync(actionFile)
    for (const offset of [16, Math.floor(original.length / 2), original.length - 1]) {
      const damaged = Buffer.from(original)
      damaged[offset] ^= 1
      writeFileSync(actionFile, damaged)
      assert.equal((await submit('folder', create.previewId)).status, 'error')
      assert.equal(writes.length, 0)
    }
    writeFileSync(actionFile, original)
    ok(await submit('folder', create.previewId))
    assert.equal((await submit('folder', create.previewId)).status, 'error')
    assert.equal(
      (await call('folder', { action: 'rename', source: 'INBOX', destination: 'Bad' })).status,
      'error',
    )
    noMove = true
    assert.equal((await call('delete', { refs })).code, 'MOVE_UNSUPPORTED')
    noMove = false
    const del = ok(await call('delete', { refs }))
    assert.equal(del.destination, 'Trash')
    assert.equal((await submit('move', del.previewId)).status, 'error')
    const moved = ok(await cli('delete', '--submit', del.previewId, '--confirmed'))
    assert.equal(moved.results.length, 2)
    assert(db.get(refs[0]).deletedAt)
    const trash = moved.results.map((m) => m.newRef)
    assert.equal(db.get(trash[0]).folder, 'Trash')
    assert.equal((await call('delete', { refs: trash })).code, 'SAME_FOLDER')
    assert.equal(ok(await call('search', {})).total, 0)
    assert.equal(ok(await call('search', { folder: 'Trash' })).total, 2)
    const restore = ok(await cli('move', ...trash, '--destination', 'Cases'))
    const restored = ok(await submit('move', restore.previewId)).results
    const rename = ok(
      await call('folder', { action: 'rename', source: 'Cases', destination: 'Support' }),
    )
    ok(await cli('folder', '--submit', rename.previewId, '--confirmed'))
    const ref = restored[0].newRef
    assert.equal(db.get(ref).folder, 'Support')
    reset = true
    const stale = ok(await call('delete', { refs: [ref] }))
    assert.equal((await submit('delete', stale.previewId)).code, 'STALE_OR_READONLY')
    reset = false
    drop = true
    const lost = ok(await call('delete', { refs: [ref] }))
    const lostPath = join(dataDir(root), 'tmp', 'action-' + lost.previewId)
    const lostBytes = readFileSync(lostPath)
    const uncertain = await submit('delete', lost.previewId)
    assert.equal(uncertain.data.unknown, true)
    writeFileSync(lostPath, lostBytes)
    const count = writes.length
    assert.equal((await submit('delete', lost.previewId)).code, 'PREVIEW_EXPIRED_OR_USED')
    assert.equal(writes.length, count)
    assert.equal(db.get(ref).deletedAt, null)
    drop = false
    const preview = ok(
      await call('draft', {
        action: 'create',
        message: { action: 'reply', ref, format: 'html', body: '<p>draft-only</p>' },
      }),
    )
    const draft = ok(await cli('draft', '--submit', preview.previewId, '--confirmed'))
    assert.equal(draft.draft, 'saved')
    assert.match(mime, /In-Reply-To: <41@example.invalid>/i)
    const savedMime = await (await import('mailparser')).simpleParser(mime)
    assert.match(savedMime.html, /draft-only[\s\S]*blockquote/)
    assert.match(savedMime.text, /draft-only[\s\S]*正文123/)
    assert.equal((await cli('send', '--submit', preview.previewId, '--confirmed')).status, 'error')
    assert.equal(ok(await cli('draft', 'list')).items[0].ref, draft.ref)
    assert.match(ok(await call('draft', { action: 'get', ref: draft.ref })).body, /draft-only/)
    const update = ok(
      await call('draft', { action: 'update', ref: draft.ref, message: { body: 'changed' } }),
    )
    const saved = ok(await submit('draft', update.previewId))
    assert.notEqual(saved.ref, draft.ref)
    const outgoing = ok(await call('send', { action: 'fromDraft', ref: saved.ref }))
    assert.match(outgoing.text, /changed/)
    messages.set(draftId, messages.get(draftId).replace('changed', 'third party edit'))
    assert.equal((await submit('send', outgoing.previewId)).code, 'PREVIEW_CHANGED')
    const trashPlan = ok(await call('draft', { action: 'delete', ref: saved.ref }))
    ok(await submit('draft', trashPlan.previewId))
    assert.equal(boxes.get('Drafts').length, 0)
    assert.equal(smtpConnections, 0)
    for (const [mode, expected] of [
      ['ok', 'accepted'],
      ['reject', 'partial'],
      ['drop', 'unknown'],
    ]) {
      smtpMode = mode
      const to = ['demo@example.invalid']
      if (mode === 'reject') to.push('reject@example.invalid')
      const preview = ok(
        await call('draft', { action: 'create', message: { to, subject: 'mock', body: 'sample' } }),
      )
      const saved = ok(await submit('draft', preview.previewId))
      const ready = ok(await call('send', { action: 'fromDraft', ref: saved.ref }))
      const result = await submit('send', ready.previewId)
      assert.equal(result.data.delivery, expected)
      assert.equal(boxes.get('Drafts').includes(draftId), mode !== 'ok')
      assert.equal((await submit('send', ready.previewId)).data.replayed, true)
    }
    assert.equal(smtpConnections, 3)
    console.log('PASS fromDraft accepted, partially refused, disconnected, cleanup and no replay')
    console.log(
      'PASS folder, batch trash, restore, stale UID, uncertain result, draft without SMTP, body limits via CLI and MCP',
    )
  } finally {
    await client.close()
    db.close()
    smtp.close()
    srv.close()
  }
}
