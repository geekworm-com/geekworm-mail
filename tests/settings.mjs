import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'

const root = mkdtempSync(resolve('build/runs/gui-'))
const helper = join(root, 'driver.exe')
const app = join(root, 'mail.cjs')
execFileSync(join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'), [
  '/nologo',
  '/codepage:65001',
  '/platform:x64',
  '/target:winexe',
  '/reference:System.Web.Extensions.dll',
  '/main:TestSettings',
  '/out:' + helper,
  resolve('src/windows/Settings.cs'),
  resolve('tests/Settings.cs'),
])
await build({
  entryPoints: ['src/main.ts'],
  platform: 'node',
  bundle: true,
  outfile: app,
  define: { VERSION: '"test"', THIRD_PARTY: '""' },
  plugins: [
    {
      name: 'editor-test',
      setup(b) {
        b.onLoad({ filter: /[\\/]settings\.json$/ }, () => ({
          loader: 'json',
          contents: JSON.stringify(readFileSync(helper, 'base64')),
        }))
      },
    },
  ],
})
const cli = (...args) =>
  JSON.parse(
    execFileSync(process.execPath, [app, ...args], {
      env: { ...process.env, LOCALAPPDATA: root },
      timeout: 20000,
      windowsHide: true,
      encoding: 'utf8',
    }),
  )
assert.equal(cli('--settings', '--json').status, 'ok')
const [account] = cli('--accounts').data
assert.equal(account.address, 'b@example.invalid')
assert.equal(account.smtp.security, 'starttls')
assert.equal(JSON.parse(readFileSync(join(root, 'config.json'))).accounts[0].password, '')
assert.equal(readdirSync(join(root, 'Geekworm/Mail/credentials')).length, 2)
console.log('PASS Windows settings, private pipe, two providers, DPAPI, default, edit, removal')
