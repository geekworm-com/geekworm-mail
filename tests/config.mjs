import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
export const mac = process.platform === 'darwin'
export const dataDir = root => join(root, mac ? 'Library/Application Support/Geekworm Mail' : 'Geekworm/Mail')
export const cacheDir = root => mac ? join(root, 'Library/Caches/Geekworm Mail') : join(dataDir(root), 'attachments')
export function configPath(root) {
  const dir = mac ? dataDir(root) : root
  mkdirSync(dir, {recursive:true, mode:0o700})
  return join(dir, 'config.json')
}
export function config(root, rows) {
  writeFileSync(
    configPath(root),
    JSON.stringify({
      accounts: rows.map(({ address, imap, smtp, ...rest }) => ({
        email: address,
        imap: { security: 'ssl', ...imap },
        smtp: { security: 'ssl', ...smtp },
        ...rest,
      })),
    }),
  )
}
