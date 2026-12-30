import { writeFileSync, renameSync, readFileSync, rmSync } from 'node:fs'
import { randomUUID, createHash } from 'node:crypto'
import { MailError } from './model'
import { encodeCredential, decodeCredential, secretPath } from '@platform/local'

export { dataRoot, promptPassword, secretPath } from '@platform/local'

type Owner = { id: string; address: string; settings: string }
function binding(owner: Owner) {
  const { imap, smtp } = JSON.parse(owner.settings)
  return createHash('sha256')
    .update(JSON.stringify([owner.id, owner.address, imap, smtp]))
    .digest()
}
export function saveSecret(owner: Owner, secret: Buffer) {
  if (!secret.length) throw new MailError('EMPTY_SECRET')
  const path = secretPath(owner.id),
    tmp = path + '.' + randomUUID()
  const payload = Buffer.concat([binding(owner), secret])
  try {
    writeFileSync(tmp, encodeCredential(payload), { flag: 'wx' })
    renameSync(tmp, path)
  } catch (e) {
    if (e instanceof MailError) throw e
    throw new MailError('CREDENTIAL_SAVE_FAILED')
  } finally {
    payload.fill(0)
    rmSync(tmp, { force: true })
  }
}
export function readSecret(owner: Owner) {
  let payload: Buffer
  try {
    payload = decodeCredential(readFileSync(secretPath(owner.id)))
  } catch (e) {
    if (e instanceof MailError) throw e
    throw new MailError('CREDENTIAL_UNAVAILABLE')
  }
  try {
    if (!payload.subarray(0, 32).equals(binding(owner))) throw new MailError('CREDENTIAL_TARGET_CHANGED')
    return Buffer.from(payload.subarray(32))
  } finally {
    payload.fill(0)
  }
}
