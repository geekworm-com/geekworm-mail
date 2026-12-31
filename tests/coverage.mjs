import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { buildSync } from 'esbuild'
buildSync({ entryPoints: ['src/query.ts'], outfile: 'build/coverage.cjs', bundle: true, platform: 'node' })
const { search, searchSchema } = (await import('../build/coverage.cjs')).default
const db = new DatabaseSync(':memory:')
db.exec('CREATE TABLE messages(id,account_id,folder,uid_validity,received_at,record_id,seen,flagged,labels,deleted_at)')
const INBOX = { validity: 1, covered: [{ from: '2026-03-01', until: '2026-04-01' }], lastSuccess: '2026-04-01' }
const account = () => ({ id: '1', list_state: '{}', sync_state: JSON.stringify({ folders: { INBOX } }) })
const check = (from, until) => search({ db, account }, searchSchema.parse({ from, until }))
const prior = check('2026-02-28T16:30:00Z', '2026-02-28T17:00:00Z')
assert.equal(prior.complete, false)
assert.deepEqual(check('2026-03-01T00:30:00+08:00', '2026-03-01T01:00:00+08:00'), prior)
assert.equal(check('2026-03-01T08:00:00+08:00', '2026-04-01T08:00:00+08:00').complete, true)
const history = check(undefined, '2026-03-12T00:00:00Z')
assert.equal(history.complete, false)
assert.deepEqual(history.gaps, [{ folder: 'INBOX', from: undefined, until: '2026-03-01' }])
assert.equal(check(undefined, '2026-02-01T00:00:00Z').gaps[0].until, '2026-02-01')
assert.equal(check().complete, true)
db.close()
console.log('PASS equivalent offsets, exclusive end and open historical range')
