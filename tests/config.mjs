import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
export function config(root, rows) {
  writeFileSync(
    join(root, 'config.json'),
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
