import { spawnSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
const root = mkdtempSync(resolve('build/runs/v12-web-'))
const bin = resolve('build', process.platform === 'darwin' ? 'macos' : '', 'geekworm-mail.cjs')
function cli(args, body, expect = 'ok') {
  const r = spawnSync(
    process.execPath,
    [bin, '--data-dir', root, ...args.split(' '), ...(body ? ['--stdin'] : [])],
    { input: JSON.stringify(body), encoding: 'utf8' },
  )
  const o = JSON.parse(r.stdout)
  assert.equal(o.status, expect, JSON.stringify(o).slice(0, 210))
  return o.data
}
const endpoint = { host: '127.0.0.1', port: 1, security: 'ssl' }
const emails = ['first@example.invalid', 'second@example.invalid']
for (const email of emails)
  cli('account add', { email, imap: endpoint, smtp: endpoint, password: randomUUID() })
cli('account set-default --account ' + emails[0])
const db = new DatabaseSync(join(root, 'mail.sqlite'))
const blob = Buffer.from('local mock files only')
const key = createHash('sha256').update(blob).digest('hex')
const path = join(root, 'attachments', key)
writeFileSync(path, blob)
const boundary = '{"null":{"INBOX":{"validity":1,"uid":1}}}'
for (const { id } of db.prepare('select id from accounts').all()) {
  const synced = (role) => ({
    role,
    validity: 1,
    lastSuccess: '2026-01-04',
    covered: [{ from: '2026-01-01', until: '2026-01-04' }],
  })
  db.prepare('update accounts set list_state=?,sync_state=? where id=?').run(
    boundary,
    JSON.stringify({ folders: { INBOX: synced('Inbox'), Sent: synced('Sent') } }),
    id,
  )
  for (let i = 1; i <= 4; i++) {
    const date = '2026-01-0' + i + 'T00:00:00.000Z'
    const row = db
      .prepare(
        `INSERT INTO messages(record_id,account_id,folder,uid_validity,uid,mail_key,message_id,in_reply_to,refs,from_addr,sender,to_addr,cc,reply_to,subject,sent_at,received_at,body,html,headers,seen,flagged,deleted_at,synced_at,labels) VALUES(?,?,?,1,?,'<x@x.invalid>','<x@x.invalid>','','','user@test.invalid','','','','','case',?,?,'sample','','',?,?,?,?,'["one","two"]')`,
      )
      .run(
        randomUUID(),
        id,
        i === 2 ? 'Sent' : 'INBOX',
        i,
        date,
        date,
        i === 2 ? 1 : 0,
        i === 1 ? 1 : 0,
        i === 3 ? date : null,
        date,
      )
    if (i === 1)
      db.prepare(
        "insert into attachments(message_row,part,name,mime,sha256,cache_path) values(?,'2','mock','text/plain',?,?)",
      ).run(row.lastInsertRowid, key, path)
  }
}
const period = ' --from 2026-01-01T00:00:00Z --until 2026-01-04T00:00:00Z'
for (const group of ['domain', 'sender', 'folder', 'label']) {
  const out = cli('stats --group-by ' + group + period)
  assert.deepEqual(
    [out.total, out.received, out.sent, out.flagged, out.unread, out.coverageComplete],
    [2, 1, 1, 1, 1, true],
  )
  if (group === 'label') assert.deepEqual(out.groups, { one: 2, two: 2 })
}
assert.equal(cli('stats --latest', undefined, 'partial').coverageComplete, false)
assert.equal(db.prepare('select list_state from accounts').get().list_state, boundary)
assert.equal(cli('cache usage').attachmentBytes, blob.length)
assert.equal(cli('cache clean-attachments --account ' + emails[0]).count, 0)
const plan = cli('cache clean-attachments')
assert.equal(plan.count, 1)
assert.equal(
  cli('cache clean-attachments --submit ' + plan.previewId + ' --confirmed', undefined, 'partial')
    .deleted,
  0,
)
assert(existsSync(path))
assert(cli('cache verify', undefined, 'partial').issues.includes('INDEX_MISMATCH'))
cli('cache rebuild-index')
assert.equal(cli('cache verify').issues.length, 0)
writeFileSync(path, 'damaged')
assert(cli('cache verify', undefined, 'partial').issues.some((i) => i.startsWith('HASH_MISMATCH')))
db.close()
console.log(
  'PASS 2 account sets, multi-label counts, duplicate IDs, date limits, refresh failure, shared cache, offline retention, index rebuild, hash mismatch',
)
