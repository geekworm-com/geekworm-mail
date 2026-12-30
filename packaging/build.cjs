const fs = require('node:fs')
const { execFileSync } = require('node:child_process')
const version = require('../package.json').version
fs.mkdirSync('build', { recursive: true })
const csc = require('node:path').join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
const presets = require('../src/providers.json').map(([label, imap, smtp, port, security]) => ({
  label, imap: {host: imap, port: 993, security: 'ssl'}, smtp: {host: smtp, port, security}
}))
fs.writeFileSync('build/providers.json', JSON.stringify(presets))
fs.writeFileSync('build/template.json', JSON.stringify({accounts: presets.slice(0,2).map(({imap,smtp}, i) =>
  ({email:'', password:'', default:i===0, imap, smtp}))}, null, 2) + '\n')
fs.writeFileSync('build\\Version.cs', '[assembly: System.Reflection.AssemblyVersion("' + version + '")]')
execFileSync(csc, ['/nologo', '/resource:build/template.json,template', '/resource:packaging/runtime.cjs,probe', '/reference:System.Web.Extensions.dll', '/codepage:65001', '/target:winexe', '/platform:x64',
  '/out:build\\install.exe', 'packaging\\Install.cs', 'build\\Version.cs'], { stdio: 'inherit' })
fs.writeFileSync('build/installer.json', JSON.stringify({
  exe: fs.readFileSync('build/install.exe', 'base64'),
  cmd: fs.readFileSync('packaging/geekworm-mail.cmd', 'base64'),
}))
execFileSync(csc, ['/nologo', '/platform:x64', '/reference:System.Security.dll',
  '/out:build\\credentials.exe', 'src\\windows\\Credentials.cs'], { stdio: 'inherit' })
fs.writeFileSync('build/credentials.json', JSON.stringify(fs.readFileSync('build/credentials.exe', 'base64')))
execFileSync(csc, ['/nologo', '/codepage:65001', '/platform:x64', '/target:winexe',
  '/reference:System.Web.Extensions.dll','/out:build/settings.exe','src\\windows\\Settings.cs'], {stdio:'inherit'})
fs.writeFileSync('build/settings.json', JSON.stringify(fs.readFileSync('build/settings.exe','base64')))
const options = {
  entryPoints: ['src/main.ts'],
  outfile: 'build/geekworm-mail.cjs',
  bundle: true,
  platform: 'node',
  target: 'node22.23.4',
  banner: { js: fs.readFileSync('packaging/runtime.cjs','utf8') + `
{
  const runtime = inspectMailRuntime()
  if (runtime.code !== 'OK') {
    console.error(runtime.code + ': Geekworm Mail requires Windows x64 Node.js 22.23.4+ with SQLite and FTS5. See INSTALL.md or https://nodejs.org/en/download')
    process.exit(1)
  }
}
` },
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
