import { join, isAbsolute } from 'node:path'
import { mkdirSync, mkdtempSync, rmdirSync, writeFileSync, renameSync, readFileSync, rmSync } from 'node:fs'
import { randomUUID, createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { MailError } from './model'

export function dataRoot() {
  const base = process.env.LOCALAPPDATA
  if (!base || !isAbsolute(base)) throw new MailError('NO_LOCAL_APP_DATA')
  const dir = join(base, 'Geekworm', 'Mail')
  for (const folder of ['credentials', 'attachments', 'tmp', 'logs'])
    mkdirSync(join(dir, folder), { recursive: true })
  return dir
}
// esbuild embeds the helper in both editions. Only executable code is staged on disk.
const helper = Buffer.from(require('../build/credentials.json'), 'base64')
export function dpapi(method: 'Protect' | 'Unprotect', data: Buffer) {
  return credentialOperation(method, data)
}
export function promptPassword() {
  return credentialOperation('prompt')
}
function credentialOperation(method: 'Protect' | 'Unprotect' | 'prompt', data?: Buffer) {
  const prompt = method === 'prompt'
  let dir: string | undefined
  try {
    dir = mkdtempSync(join(dataRoot(), 'tmp', 'credential-'))
    const exe = join(dir, 'credentials.exe')
    writeFileSync(exe, helper, { flag: 'wx' })
    const result = spawnSync(exe, [method], {
      cwd: dir,
      input: data,
      windowsHide: !prompt,
      maxBuffer: 8 * 1024 * 1024,
      timeout: prompt ? 0 : 15000,
      stdio: [prompt ? 'inherit' : 'pipe', 'pipe', 'ignore'],
    })
    if (result.status === 0 && !result.error && result.stdout) return result.stdout
    if (result.status === 3 && prompt) throw new MailError('CREDENTIAL_CANCELLED')
    if (result.status === 2)
      throw new MailError(method === 'Protect' ? 'CREDENTIAL_SAVE_FAILED' : 'CREDENTIAL_DECRYPT_FAILED')
    throw new MailError('CREDENTIAL_HELPER_FAILED')
  } catch (e) {
    if (e instanceof MailError) throw e
    throw new MailError('CREDENTIAL_HELPER_FAILED')
  } finally {
    if (dir) {
      try {
        rmSync(join(dir, 'credentials.exe'), { force: true })
        rmdirSync(dir)
      } catch { /* A scanner may still hold the executable. No secrets are stored here. */ }
    }
  }
}
export function secretPath(id: string) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw new MailError('INVALID_ACCOUNT')
  return join(dataRoot(), 'credentials', id + '.dpapi')
}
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
    writeFileSync(tmp, dpapi('Protect', payload), { flag: 'wx' })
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
    payload = dpapi('Unprotect', readFileSync(secretPath(owner.id)))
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
