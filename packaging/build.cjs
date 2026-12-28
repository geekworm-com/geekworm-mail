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
require('esbuild').buildSync({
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
})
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
