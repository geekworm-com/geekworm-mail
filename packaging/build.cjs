const fs = require('node:fs')
const { execFileSync } = require('node:child_process')
const version = require('../package.json').version
fs.mkdirSync('build', { recursive: true })
const csc = require('node:path').join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
execFileSync(csc, ['/nologo', '/codepage:65001', '/target:winexe', '/platform:x64',
  '/out:build\\install.exe', 'packaging\\Install.cs'], { stdio: 'inherit' })
fs.writeFileSync('build/installer.json', JSON.stringify({
  exe: fs.readFileSync('build/install.exe', 'base64'),
  cmd: fs.readFileSync('packaging/lite/geekworm-mail.cmd', 'base64'),
}))
execFileSync(csc, ['/nologo', '/platform:x64', '/reference:System.Security.dll',
  '/out:build\\credentials.exe', 'packaging\\Credentials.cs'], { stdio: 'inherit' })
fs.writeFileSync('build/credentials.json', JSON.stringify(fs.readFileSync('build/credentials.exe', 'base64')))
const template = fs.readFileSync('packaging/config.ini', 'utf8')
if (!/^\[mail\]\r?\nemail =\r?\npassword =\r?\n/.test(template))
  throw new Error('Use an empty account template for builds')
if (fs.existsSync('build/config.ini') && fs.readFileSync('build/config.ini', 'utf8') !== template)
  throw new Error('Move custom build/config.ini out of the build directory before building')
fs.copyFileSync('packaging/config.ini', 'build/config.ini')
const options = {
  entryPoints: ['src/main.ts'],
  outfile: 'build/geekworm-mail.cjs',
  bundle: true,
  platform: 'node',
  target: 'node24',
  banner: { js: `if (process.arch !== 'x64' || process.platform !== 'win32' || parseInt(process.versions.node, 10) < 24 || !process.versions.sqlite) {
  console.error('Geekworm Mail Lite requires Windows x64 Node.js 24+ with SQLite. Found ' + process.version + ' ' + process.arch + '. Install Node.js or use the standalone package.')
  process.exit(1)
}` },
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
fs.writeFileSync(
  'build/sea.json',
  JSON.stringify({
    main: 'build/geekworm-mail.cjs',
    output: 'build/geekworm-mail.exe',
    disableExperimentalSEAWarning: true,
  }),
)
execFileSync('node_modules/node-win-x64/bin/node.exe', ['--build-sea=build/sea.json'], {
  stdio: 'inherit',
})
for (const file of ['geekworm-mail.exe', 'geekworm-mail.cjs']) {
  const hash = require('node:crypto')
    .createHash('sha256')
    .update(fs.readFileSync('build/' + file))
    .digest('hex')
  fs.writeFileSync('build/' + file + '.sha256', hash + '  ' + file + '\n')
}
