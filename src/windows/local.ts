import { customRoot } from '../directory'
import { createHash } from 'node:crypto'
import { join, isAbsolute } from 'node:path'
import { mkdirSync, mkdtempSync, rmdirSync, writeFileSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { MailError } from '../model'

export const configFile = join(customRoot ?? __dirname, 'config.json')

export function attachmentCache() {
  return join(dataRoot(), 'attachments')
}

export function dataRoot(readOnly = false) {
  if(customRoot) return customRoot
  const base = process.env.LOCALAPPDATA
  if (!base || !isAbsolute(base)) throw new MailError('NO_LOCAL_APP_DATA')
  const dir = join(base, 'Geekworm', 'Mail')
  if (readOnly) return dir
  for (const folder of ['credentials', 'attachments', 'tmp', 'logs'])
    mkdirSync(join(dir, folder), { recursive: true })
  return dir
}
// esbuild embeds the Windows helper. Only executable code is staged on disk.
const helper = Buffer.from(require('../../build/credentials.json'), 'base64')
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
export function secretPath(id: string, readOnly = false) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw new MailError('INVALID_ACCOUNT')
  return join(dataRoot(readOnly), 'credentials', id + '.dpapi')
}

// Check the complete stored file for corruption. DPAPI still protects the payload.
export function protectPreview(data: Buffer) {
  const blob = credentialOperation('Protect', data)
  return Buffer.concat([blob, createHash('sha256').update(blob).digest()])
}
export function unprotectPreview(data: Buffer) {
  const blob = data.subarray(0, -32)
  if (!blob.length || !createHash('sha256').update(blob).digest().equals(data.subarray(-32)))
    throw new MailError('INVALID_PREVIEW')
  return credentialOperation('Unprotect', blob)
}
export function encodeCredential(data: Buffer) {
  return credentialOperation('Protect', data)
}
export function decodeCredential(data: Buffer) {
  return credentialOperation('Unprotect', data)
}
