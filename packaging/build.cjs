const fs = require('node:fs')
const version = require('../package.json').version
fs.mkdirSync('build', { recursive: true })
const presets = require('../src/providers.json').map(([label, imap, smtp, port, security]) => ({
  label, imap: {host: imap, port: 993, security: 'ssl'}, smtp: {host: smtp, port, security}
}))
fs.writeFileSync('build/providers.json', JSON.stringify(presets))
fs.writeFileSync('build/template.json', JSON.stringify({accounts: presets.slice(0,2).map(({imap,smtp}, i) =>
  ({email:'', password:'', default:i===0, imap, smtp}))}, null, 2) + '\n')
const mac = process.argv[2] === 'macos'
const banner = mac ? fs.readFileSync('packaging/runtime.cjs', 'utf8') + `
{
  const runtime = inspectMailRuntime('macos')
  if (runtime.code !== 'OK') {
    console.error(runtime.code + ' 请安装 macOS arm64 或 x64 的 Node.js 22.23.4+（含 SQLite 和 FTS5），建议使用 24 LTS。https://nodejs.org/')
    process.exit(1)
  }
  process.umask(0o077)
}
` : require('./build-windows.cjs')(version)
const options = {
  tsconfig: mac ? 'tsconfig.macos.json' : 'tsconfig.json',
  entryPoints: ['src/main.ts'],
  outfile: mac ? 'build/macos/geekworm-mail.cjs' : 'build/geekworm-mail.cjs',
  bundle: true,
  platform: 'node',
  target: 'node22.23.4',
  banner: { js: banner },
  define: { VERSION: JSON.stringify(version) },
}
const { join } = require('node:path')
const read = (p) => fs.readFileSync(p, 'utf8')
const esbuild = require('esbuild')
const inputs = esbuild.buildSync({ ...options, write: false, metafile: true }).metafile.inputs
const packages = new Set()
for (const input of Object.keys(inputs)) {
  if (!input.startsWith('node_modules/')) continue
  const match = input.match(/^(.+\/node_modules\/|node_modules\/)(@[^/]+\/)?[^/]+/)
  if (match) packages.add(match[0])
}
let notices = ''
for (const dir of [...packages].sort()) {
  const pkg = JSON.parse(read(join(dir, 'package.json')))
  notices += '\n\n--- ' + pkg.name + ' ' + pkg.version + ' (' + pkg.license + ') ---\n'
  const files = fs.readdirSync(dir).filter((x) => /^(licen[cs]e|notice|copying)(\..*)?$/i.test(x))
  for (const f of files) notices += read(join(dir, f)) + '\n'
  if (!files.length) notices += 'https://www.npmjs.com/package/' + pkg.name + '/v/' + pkg.version + '\n'
}
options.define.THIRD_PARTY = JSON.stringify(notices)
esbuild.buildSync(options)
const file = options.outfile
const hash = require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex')
fs.writeFileSync(file+'.sha256', hash+'  geekworm-mail.cjs\n')
if (mac) {
  const files = ['install.command', 'geekworm-mail', 'INSTALL.md']
  for (const name of files) {
    const dest = join('build/macos', name)
    fs.copyFileSync(join('packaging/macos', name), dest)
    fs.chmodSync(dest, name.endsWith('.md') ? 0o644 : 0o755)
  }
  if (process.platform === 'darwin') {
    const tmp = require('node:crypto').randomUUID() + '.zip'
    require('node:child_process').execFileSync('/usr/bin/zip', ['-Xq', tmp, ...files, 'geekworm-mail.cjs'],
      { cwd: 'build/macos' })
    fs.renameSync(join('build/macos', tmp), join('build/macos', 'Geekworm-Mail-' + version + '-macos.zip'))
  }
}
