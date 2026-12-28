const { mkdirSync, writeFileSync } = require('node:fs')
const { execFileSync } = require('node:child_process')
const version = require('./package.json').version
mkdirSync('build', { recursive: true })
require('esbuild').buildSync({
  entryPoints: ['src/main.ts'],
  outfile: 'build/geekworm-mail.cjs',
  bundle: true,
  platform: 'node',
  target: 'node24',
  define: { VERSION: JSON.stringify(version) },
})
writeFileSync(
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
  const hash = require('node:crypto').createHash('sha256').update(require('node:fs').readFileSync('build/' + file)).digest('hex')
  writeFileSync('build/' + file + '.sha256', hash + '  ' + file + '\n')
}