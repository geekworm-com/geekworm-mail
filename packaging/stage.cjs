const fs = require('node:fs')
const { join, resolve } = require('node:path')
const version = require('../package.json').version
const { execFileSync } = require('node:child_process')
const assert = require('node:assert/strict')
const lite = process.argv[2] === 'lite'
const exe = lite ? 'geekworm-mail.cjs' : 'geekworm-mail.exe'
const read = (p) => fs.readFileSync(p, 'utf8')
assert.equal(
  JSON.parse(
    execFileSync(
      lite ? process.execPath : resolve('build', exe),
      lite ? [resolve('build', exe), '--version', '--json'] : ['--version', '--json'],
    ),
  ).data.version,
  version,
)
const sha = (p) => require('node:crypto').createHash('sha256').update(fs.readFileSync(p)).digest('hex')
assert.equal(sha(join('build', exe)), read(join('build', exe + '.sha256')).split(' ')[0])
const out = fs.mkdtempSync(resolve('build/stage-'))
for (const file of [exe, exe + '.sha256', 'install.exe']) fs.copyFileSync(join('build', file), join(out, file))
for (const file of ['INSTALL.md', 'USAGE.md', 'codex.example.toml', 'workbuddy.example.json'])
  fs.copyFileSync(
    join(__dirname, lite && file.includes('.example.') ? 'lite/' + file : file),
    join(out, file),
  )
if (lite) fs.copyFileSync(join(__dirname, 'lite/geekworm-mail.cmd'), join(out, 'geekworm-mail.cmd'))
const template = read(join(__dirname, 'config.ini'))
const settings = template.replaceAll('\r', '').trim().split('\n')
const validServer = (start, name) =>
  settings[start] === '[' + name + ']' &&
  /^host = [a-zA-Z0-9.-]+$/.test(settings[start + 1]) &&
  /^port = [1-9]\d{0,4}$/.test(settings[start + 2]) &&
  Number(settings[start + 2].slice(7)) <= 65535 &&
  /^security = (ssl|starttls)$/.test(settings[start + 3])
if (
  settings.length !== 13 ||
  settings.slice(0, 4).join('\n') !== '[mail]\nemail =\npassword =\n' ||
  !validServer(4, 'imap') ||
  settings[8] !== '' ||
  !validServer(9, 'smtp')
)
  throw new Error('Refusing to package an invalid or non-empty account template')
fs.writeFileSync(join(out, 'config.ini'), template)
const inputs = require('esbuild').buildSync({
  entryPoints: ['src/main.ts'],
  bundle: true,
  platform: 'node',
  target: 'node24',
  define: { VERSION: JSON.stringify(version) },
  write: false,
  metafile: true,
}).metafile.inputs
const packages = new Set()
for (const input of Object.keys(inputs)) {
  if (!input.startsWith('node_modules/')) continue
  const match = input.match(/^(.+\/node_modules\/|node_modules\/)(@[^/]+\/)?[^/]+/)
  if (match) packages.add(match[0])
}
const node = require('../node_modules/node-win-x64/package.json').version
let notices = lite
  ? ''
  : 'Node.js ' + node + ' — https://github.com/nodejs/node/blob/v' + node + '/LICENSE\n'
for (const dir of [...packages].sort()) {
  const pkg = JSON.parse(read(join(dir, 'package.json')))
  notices += '\n\n--- ' + pkg.name + ' ' + pkg.version + ' (' + pkg.license + ') ---\n'
  const files = fs.readdirSync(dir).filter((x) => /^(licen[cs]e|notice|copying)(\..*)?$/i.test(x))
  for (const f of files) notices += read(join(dir, f)) + '\n'
  if (!files.length) notices += 'https://www.npmjs.com/package/' + pkg.name + '/v/' + pkg.version + '\n'
}
fs.writeFileSync(join(out, 'THIRD-PARTY.txt'), notices)
console.log(out)
