import { join, isAbsolute } from 'node:path'
import { mkdirSync, writeFileSync, renameSync, readFileSync, rmSync } from 'node:fs'
import { randomUUID, createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { MailError } from './model'

export function dataRoot() {
  const base = process.env.LOCALAPPDATA
  if (!base || !isAbsolute(base)) throw new MailError('NO_LOCAL_APP_DATA')
  const dir = join(base, 'Geekworm', 'Mail')
  for (const folder of ['credentials', 'attachments', 'tmp', 'logs'])
    mkdirSync(join(dir, folder), { recursive: true })
  return dir
}
export function dpapi(method: 'Protect' | 'Unprotect', data: Buffer) {
  const ps = join(process.env.SystemRoot!, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const script =
    "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $v=[Console]::OpenStandardInput(); $buf=New-Object IO.MemoryStream; $v.CopyTo($buf); $b=[Security.Cryptography.ProtectedData]::" +
    method +
    "($buf.ToArray(),$null,'CurrentUser'); [Console]::OpenStandardOutput().Write($b,0,$b.Length)"
  try {
    return execFileSync(ps, ['-NoProfile', '-NonInteractive', '-Command', script], {
      input: data,
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
      timeout: 15000,
      stdio: ['pipe', 'pipe', 'ignore'],
    })
  } catch {
    throw new MailError('CREDENTIAL_UNAVAILABLE')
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
  } finally {
    payload.fill(0)
    rmSync(tmp, { force: true })
  }
}
export function readSecret(owner: Owner) {
  let payload: Buffer
  try {
    payload = dpapi('Unprotect', readFileSync(secretPath(owner.id)))
  } catch {
    throw new MailError('CREDENTIAL_UNAVAILABLE')
  }
  try {
    if (!payload.subarray(0, 32).equals(binding(owner))) throw new MailError('CREDENTIAL_TARGET_CHANGED')
    return Buffer.from(payload.subarray(32))
  } finally {
    payload.fill(0)
  }
}
