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
for (const file of [exe, 'install.exe']) fs.copyFileSync(join('build', file), join(out, file))
fs.copyFileSync(join(__dirname, 'INSTALL.md'), join(out, 'INSTALL.md'))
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
console.log(out)
