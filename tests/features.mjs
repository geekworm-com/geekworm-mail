import { cacheDir, mac } from './config.mjs'
import {config as setConfig} from './config.mjs'
import { pdf as makePDF, png } from './samples.mjs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { createServer } from 'node:tls'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { existsSync, chmodSync, readFileSync, writeFileSync, mkdirSync, unlinkSync } from 'node:fs'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { simpleParser } from 'mailparser'
export async function features({ root, exe, prefix, env, Store, saveSecret, cli, email, account, ca,traffic }) {
  const docs = join(root, '附件 测试')
  mkdirSync(docs)
  const smtp = createServer(
    { key: readFileSync(join(root, 'key.pem')), cert: readFileSync(ca) },
    (socket) => {
      socket.on('error', () => {})
      const out = (line) => socket.write(line + '\r\n')
      out('220 local')
      let body = null
      createInterface({ input: socket, crlfDelay: Infinity }).on('line', (line) => {
        if (body !== null) {
          if (line !== '.') {
            body.push(line)
            return
          }
          deliveries.push(body.join('\r\n'))
          body = null
          if (drop) return socket.destroy()
          return out(finalReply)
        }
        if (line.startsWith('EHLO')) return out('250-local\r\n250 AUTH PLAIN')
        if (line.startsWith('AUTH')) return out('235 authenticated')
        if (line.startsWith('RCPT') && line.includes('reject@')) return out('550 refused')
        if (line === 'DATA') {
          body = []
          return out('354 send')
        }
        if (line === 'QUIT') return socket.end('221 bye\r\n')
        out('250 ok')
      })
    },
  )
  let drop = false
  let finalReply = '250 queued'
  const deliveries = []
  smtp.listen(0, '127.0.0.1')
  await once(smtp, 'listening')
  const client = new Client({ name: 'feature-test', version: '1' })
  const call = async (name, args) =>
    JSON.parse((await client.callTool({ name: 'mail_' + name, arguments: args })).content[0].text)
  const s = new Store()
  try {
    await client.connect(new StdioClientTransport({ command: exe, args: [...prefix, 'mcp'], env, cwd: root }))
    s.configure([
      {
        ...account,
        smtp: { host: '127.0.0.1', port: smtp.address().port },
        aliases: ['alias@example.invalid'],
      },
    ])
    setConfig(root,s.accounts())
    saveSecret(s.account(), Buffer.from('local-only'))
    const checked = await cli('--check', '--json')
    assert.deepEqual(checked.data, { address: email, imap: 'OK', smtp: 'OK', complete: true })
    assert.equal(deliveries.length, 0)
    console.log('PASS login only IMAP and SMTP')
    const m = {
      folder: 'Cases',
      uidValidity: 900,
      receivedAt: '2026-02-10T03:00:00Z',
      from: 'robot@example.invalid',
      replyTo: 'Buyer <buyer@example.invalid>',
      to: email + ', alias@example.invalid',
      cc: 'team@example.invalid',
      subject: 'X1202 TB-20719',
      body: '新信 QRS\nOn Sun, Bob wrote:\n> X1017',
      html: '<p>Test</p>',
      headers: 'Reply-To: buyer@example.invalid',
      flagged: true,
    }
    const put = (uid, extra = {}) =>
      s.ingest(email, { ...m, uid, messageId: '<case' + uid + '@example.invalid>', ...extra })
    const ref = put(1, {
      headers:m.headers+'\r\nImportance: High\r\nX-Priority: 5',
      attachments: [{ part: '2', name: '../../bad?.png', cid: 'image', mime: 'image/png', size: 8 }],
    })
    const second = put(2, {
      folder: 'Sent',
      uidValidity: 80,
      from: email,
      inReplyTo: '<case1@example.invalid>',
      receivedAt: '2026-02-11T03:00:00Z',
    })
    const third = put(3, {
      from: 'team@example.invalid',
      references: '<case1@example.invalid> <case2@example.invalid> <missing@example.invalid>',
    })
    put(4,{headers:'Priority: non-urgent'})
    const query = await cli(
      'search',
      'X1202',
      'QRS',
      '--from',
      '2026-02-10',
      '--until',
      '2026-02-12',
      '--sender',
      'robot',
      '--reply-to',
      'buyer',
      '--recipient',
      'team',
      '--flagged',
      '--unread',
      '--has-attachment',
    )
    assert.equal(query.data.total, 1)
    assert.equal(query.data.items[0].ref, ref)
    assert.equal(query.data.items[0].priority,'high')
    assert.equal(query.data.items[0].preview, m.body)
    assert.ok(!('summary' in query.data.items[0]))
    assert.equal((await call('get',{ref})).data.priority,'high')
    assert.equal((await call('get',{ref:second})).data.priority,null)
    assert.equal((await call('search',{folder:'Cases'})).data.items[0].priority,'low')
    assert.equal((await cli('search', '新信', '--field', 'subject')).data.total, 0)
    assert.equal((await cli('search', 'TB-20719', '--field', 'subject')).data.total, 4)
    const first = (await cli('search', '新信', '--folder', 'Cases', '--limit', '2')).data
    const fifth = put(5, { headers: 'X-MSMail-Priority: Normal' })
    assert.equal((await call('get', { ref: fifth })).data.priority, 'normal')
    const more = (
      await call('search', { query: '新信', folder: 'Cases', limit: 2, cursor: first.nextCursor })
    ).data
    assert.equal(more.count, 1)
    assert.equal(new Set([...first.items, ...more.items].map((x) => x.ref)).size, 3)
    assert.equal((await cli('search', 'other', '--cursor', first.nextCursor)).code, 'INVALID_CURSOR')
    const batch = await cli('get', ref, 'bad', second, '--hide-quotes', '--format', 'both', '--headers')
    assert.equal(batch.status, 'partial')
    assert.equal(batch.data.items[0].data.body, '新信 QRS')
    assert.equal(batch.data.items[0].data.html, m.html)
    assert.equal(batch.data.items[2].status, 'ok')
    s.db.exec('DROP TABLE search_index')
    const restored = await cli('search', 'X1202')
    assert.equal(restored.data.indexRebuilt, true)
    assert.equal(restored.data.total, 5)
    const thread = await call('thread', { ref })
    assert.deepEqual(
      thread.data.items.map((x) => x.ref),
      [ref, third, second],
    )
    assert.equal(thread.data.unresolved[0].reason, 'missing')
    assert.equal(thread.data.items[0].priority,'high')
    assert.equal(thread.data.items[0].preview, m.body)
    const previewPrefix = '文'.repeat(239) + '📧'
    const duplicate = put(6, { messageId: '<case1@example.invalid>', body: previewPrefix + 'unrelated' })
    const isolated = await cli('thread', duplicate)
    assert.equal(isolated.data.total, 1)
    assert.equal(isolated.data.items[0].preview, previewPrefix)
    assert.equal((await call('search', { query: 'unrelated' })).data.items[0].preview, previewPrefix)
    assert.equal(isolated.data.unresolved[0].reason, 'ambiguous')
    console.log('PASS P3 filters, cursor snapshot, batch read, quoted text, missing and ambiguous links')

    const original = (await cli('search', '--folder', 'INBOX')).data.items[0].ref
    const pdf = await cli('media', original, '--part', '2', '--dir', docs)
    assert.equal(pdf.status, 'ok', JSON.stringify(pdf))
    assert.equal(readFileSync(pdf.data.path).toString(), 'hello')
    assert.equal((await cli('media', original, '--part', '2', '--dir', docs)).code, 'FILE_EXISTS')
    const cached = await call('media', { ref: original, part: '2' })
    assert(cached.data.cached)
    unlinkSync(cached.data.path)
    assert.equal((await cli('media', original, '--part', '2')).data.cached, false)
    const different = (await cli('search', '--folder', 'INBOX')).data.items[2].ref
    const diff = await cli('media', different, '--part', '2')
    assert.equal(diff.data.name, pdf.data.name)
    assert.notEqual(diff.data.sha256, pdf.data.sha256)
    const eml = await cli('media', original, '--part', 'eml')
    assert.equal(eml.status, 'ok', JSON.stringify(eml))
    assert.equal(readFileSync(eml.data.path).toString(), 'Subject: Sample\r\n\r\nhello')
    const image = await cli('media', ref, '--part', '2', '--dir', docs)
    assert.equal(image.code, 'STALE_REF')
    const mock = (await cli('search', '--folder', 'INBOX')).data.items[1].ref
    s.db
      .prepare(
        "update attachments set name='../../bad?.png',mime='image/png',cid='image' where message_row=(select id from messages where record_id=?)",
      )
      .run(mock.split('/')[2])
    const img = (await cli('media', mock, '--part', '2', '--dir', docs)).data
    assert.equal(img.cid, 'image')
    assert.equal(img.sha256, pdf.data.sha256)
    assert.equal(img.path, join(docs, '.._.._bad_.png'))
    console.log('PASS P4 binary decoding, attachment cache, lost file, name safety, EML and CID')

    const forwarding={action:'forward',ref:original,to:['forward@example.invalid'],body:'FYI'}
    const blank=put(812,{body:'',html:'',attachments:[{part:'2',name:'only.pdf',mime:'application/pdf',size:8}]})
    s.db.prepare('UPDATE attachments SET sha256=?,cache_path=? WHERE message_row=(SELECT id FROM messages WHERE record_id=?)').run(pdf.data.sha256,cached.data.path,blank.split('/')[2])
    const noBody=await call('send',{...forwarding,ref:blank})
    assert.equal(noBody.status,'ok',JSON.stringify(noBody))
    assert.match(noBody.data.text,/Subject: X1202/)
    assert.equal(noBody.data.attachments[0].sha256,pdf.data.sha256)
    assert.equal((await call('send',{action:'reply',ref:blank,body:'reply'})).code,'QUOTE_BODY_MISSING')
    const forwarded=await call('send',forwarding)
    assert.equal(forwarded.status,'ok',JSON.stringify(forwarded))
    assert.equal(forwarded.data.attachments[0].sha256,pdf.data.sha256)
    assert.equal((await call('send',{...forwarding,includeAttachments:false})).data.attachments.length,0)
    assert.equal((await cli('cache','usage')).data.emlBytes>0,true)
    const another=await cli('media',different,'--part','eml')
    assert.equal(another.status,'ok')
    const clean=await cli('cache','clean-eml')
    assert.equal(clean.data.count>0,true)
    assert(existsSync(eml.data.path))
    const multi = put(8, { replyTo: 'a@example.invalid, b@example.invalid' })
    assert.equal(
      (await call('send', { action: 'reply', ref: multi, body: 'test' })).code,
      'EXPLICIT_TO_REQUIRED',
    )
    const noId = put(9, { messageId: '', headers: '', replyTo: '' })
    const fallback = await call('send', { action: 'reply', ref: noId, body: 'test' })
    assert.deepEqual(fallback.data.to, [m.from])
    assert.equal(fallback.data.inReplyTo, undefined)
    const json = join(root, 'draft.json')
    const draft = {
      action: 'replyAll',
      ref,
      format: 'markdown',
      body: '**Hello** ![picture](cid:pic)',
      attachments: [{ path: img.path, cid: 'pic' }, { path: pdf.data.path }],
      bcc: ['hidden@example.invalid'],
    }
    writeFileSync(json, JSON.stringify(draft))
    const preview = await cli('send', '--json', json)
    assert.equal(preview.status, 'ok', JSON.stringify(preview))
    const p = preview.data
    assert.deepEqual(p.to, ['buyer@example.invalid'])
    assert.deepEqual(p.cc, ['team@example.invalid'])
    assert(p.html.includes('<strong>'))
    assert.equal(p.quote,true)
    assert.match(p.html,/<blockquote.*<p>Test<\/p>/s)
    assert.equal((await cli('send','--json',json,'--no-quote')).data.quote,false)
    assert.match(fallback.data.text,/> 新信 QRS/)
    assert.equal(fallback.data.html,undefined)
    assert.equal(p.inReplyTo, '<case1@example.invalid>')
    assert.equal(deliveries.length, 0)
    const confirm = (id) => ({ mode: 'submit', confirmed: true, previewId: id })
    const submit = (id) => cli('send', '--submit', id, '--confirmed')
    assert.equal((await cli('send', '--submit', p.previewId)).code, 'EXPLICIT_CONFIRMATION_REQUIRED')
    writeFileSync(img.path, 'changed')
    assert.equal((await submit(p.previewId)).code, 'PREVIEW_CHANGED')
    assert.equal(deliveries.length, 0)
    const ready = (await call('send', draft)).data
    const results = await Promise.all([submit(ready.previewId), call('send', confirm(ready.previewId))])
    assert(
      results.some((x) => x.data?.delivery === 'accepted'),
      JSON.stringify(results),
    )
    assert.equal(deliveries.length, 1)
    const parsed = await simpleParser(deliveries[0])
    assert.match(deliveries[0],/multipart\/alternative/i)
    assert.match(parsed.text,/> Test/)
    assert.match(parsed.html,/<blockquote/)
    assert.equal(parsed.bcc, undefined)
    assert.equal(parsed.inReplyTo, p.inReplyTo)
    assert.equal(parsed.attachments.length, 2)
    assert.equal(parsed.attachments[0].content.toString(), 'changed')
    const replay = (await submit(ready.previewId)).data
    assert.equal(replay.replayed, true)
    assert.equal(replay.smtpCode, 250)
    assert.equal(replay.smtpResponse, '250 queued')
    const sendTo = async (to) => {
      const pv = await call('send', { to, subject: 'test', body: 'sample' })
      return call('send', confirm(pv.data.previewId))
    }
    const rejected = (await sendTo(['reject@example.invalid'])).data
    assert.equal(rejected.delivery, 'rejected')
    assert.equal(rejected.smtpCode, 550)
    const partial = (await sendTo(['reject@example.invalid', 'good@example.invalid'])).data
    assert.equal(partial.delivery, 'partial')
    assert.equal(partial.smtpCode, 250)
    assert.deepEqual(partial.rejectedDetails, [
      { recipient: 'reject@example.invalid', smtpCode: 550, smtpResponse: '550 refused' },
    ])
    const localPDF = join(docs, '中文 说明.pdf'),
      localImage = join(docs, '测试截图.png')
    const bytes = makePDF()
    const sample = {
      to: ['sample@example.invalid'],
      subject: 'Attachment',
      format: 'html',
      body: '<img src="cid:screen">',
      attachments: [{ path: localPDF }, { path: localImage, cid: 'screen' }],
    }
    assert.equal((await call('send', sample)).code, 'FILE_UNREADABLE')
    writeFileSync(localPDF, bytes)
    writeFileSync(localImage, png)
    writeFileSync(json, JSON.stringify(sample))
    const view = await cli('send', '--json', json)
    assert.equal(view.data.mode, 'preview')
    if (mac) {
      const before = deliveries.length
      chmodSync(localPDF, 0o000)
      try {
        assert.throws(() => readFileSync(localPDF), { code: 'EACCES' })
        assert.equal((await cli('send', '--json', json)).code, 'FILE_UNREADABLE')
        assert.equal((await call('send', sample)).code, 'FILE_UNREADABLE')
        assert.equal((await call('send', confirm(view.data.previewId))).code, 'FILE_UNREADABLE')
        assert.equal(deliveries.length, before)
      } finally {
        chmodSync(localPDF, 0o600)
      }
      console.log('PASS M04 macOS EACCES before preview and after confirmation, no delivery')
    }
    assert.equal((await call('send', confirm(view.data.previewId))).data.delivery, 'accepted')
    const data = await simpleParser(deliveries.at(-1))
    assert.deepEqual(data.attachments.find((x) => x.filename === '中文 说明.pdf').content, bytes)
    assert.deepEqual(data.attachments.find((x) => x.cid === 'screen').content, png)
    console.log('PASS mock delivery PDF / PNG exact bytes, Chinese filenames and missing file refusal')
    const quoteRef = put(11,{
      headers:'From: Alice <robot@example.invalid>\r\nBcc: hidden@example.invalid\r\nX-Priority: 1 (Highest)',
      html:'<div onclick="evil()">Question &amp; details</div><blockquote>history</blockquote><script>bad()</script><img src="cid:pic"><img src="cid:pic"><img src="https://remote.invalid/foo"><img src="cid:missing"><img src="cid:big">',
      attachments:[{part:'2',mime:'image/png',name:'a.png',size:png.length,cid:'<pic>'},{part:'3',mime:'application/pdf',name:'private.pdf',size:10},{part:'4',mime:'image/png',name:'big.png',size:9000000,cid:'big'}]
    })
    assert.equal((await call('get',{ref:quoteRef})).data.priority,'high')
    const {createHash}=await import('node:crypto')
    const hash=createHash('sha256').update(png).digest('hex')
    const cacheFile=join(cacheDir(root), hash)
    writeFileSync(cacheFile,png)
    s.db.prepare("update attachments set sha256=? where message_row=(select id from messages where record_id=?) and part='2'").run(hash,quoteRef.split('/')[2])
    const reply={action:'reply',ref:quoteRef,format:'html',body:'<p>Answer</p><table><tr><td>Best regards,<br>Alex &amp; Team</td></tr></table>'}
    const off=(await call('send',{...reply,quote:false})).data
    assert.equal(off.html,reply.body)
    assert.equal(off.attachments.length,0)
    assert(off.inReplyTo)
    const q=(await call('send',reply)).data
    assert.equal(q.quotedImages,1)
    assert.equal(q.omittedImages,3)
    assert.equal(q.attachments.length,1)
    assert.match(q.text,/Answer[\s\S]*Best regards,[\s\S]*Alex & Team[\s\S]*Alice <robot@example.invalid>/)
    assert.doesNotMatch(q.html,/evil|<script|remote.invalid|hidden@example|private.pdf/)
    assert.equal(q.html.split('history').length,2)
    assert(q.warnings.includes('QUOTE_IMAGE_LIMIT'))
    writeFileSync(cacheFile,'changed')
    assert.equal((await call('send',confirm(q.previewId))).code,'PREVIEW_CHANGED')
    writeFileSync(cacheFile,png)
    assert.equal((await call('send',confirm(q.previewId))).data.delivery,'accepted')
    const quoted = await simpleParser(deliveries.at(-1),{skipImageLinks:true})
    assert.equal(quoted.attachments.length,1)
    assert.deepEqual(quoted.attachments[0].content,png)
    assert(quoted.html.includes('cid:'+quoted.attachments[0].cid))
    assert.match(quoted.text,/Alex & Team/)
    console.log('PASS sender priority, quote controls, sanitized HTML, dual MIME, quoted CID and preview binding')
    finalReply = '451 4.3.0 unavailable'
    const refused = (await sendTo(['good@example.invalid'])).data
    assert.equal(refused.delivery, 'rejected')
    assert.equal(refused.smtpCode, 451)
    assert.equal(refused.smtpResponse, finalReply)
    drop = true
    const last = (await call('send', { to: ['good@example.invalid'], subject: 'drop', body: 'test' }))
      .data
    const unknown = (await submit(last.previewId)).data
    assert.equal(unknown.delivery, 'unknown')
    assert.equal(unknown.smtpCode, undefined)
    assert.equal((await submit(last.previewId)).data.replayed, true)
    assert.equal(deliveries.length, 6)
    drop=false
    finalReply='250 queued'
    const sentForward=await submit(forwarded.data.previewId)
    assert.equal(sentForward.data.delivery,'accepted')
    const forwardedMail=await simpleParser(deliveries.at(-1))
    assert.equal(forwardedMail.to.value[0].address,'forward@example.invalid')
    assert.equal(forwardedMail.attachments[0].content.toString(),'hello')
    assert.equal(forwardedMail.inReplyTo,undefined)
    assert.equal((await submit(noBody.data.previewId)).data.delivery,'accepted')
    const attachmentOnly=await simpleParser(deliveries.at(-1))
    assert.equal(attachmentOnly.attachments[0].content.toString(),'hello')
    assert.match(attachmentOnly.text,/Subject: X1202/)
    const beforeClean=traffic()
    const cleaned=await cli('cache','clean-eml','--submit',clean.data.previewId,'--confirmed')
    assert.equal(cleaned.data.deleted,2,JSON.stringify(cleaned))
    assert.equal(traffic()-beforeClean,1)
    assert(!existsSync(another.data.path))
    assert(!existsSync(eml.data.path))
    assert.equal((await cli('media',original,'--part','eml')).data.cached,false)
    assert(existsSync(pdf.data.path))
    console.log('PASS forwarded MIME and EML cache cleanup with online verification and re-download')
    console.log(
      'PASS P5 TLS SMTP, preview binding, dual submission, partial rejection, refusal, unknown and no retry',
    )
  } finally {
    s.close()
    await client.close()
    smtp.close()
  }
}
