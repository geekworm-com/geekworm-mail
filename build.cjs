const { mkdirSync, writeFileSync } = require('node:fs')
const { execFileSync } = require('node:child_process')
const version = require('./package.json').version
for (const dir of ['build', 'dist']) mkdirSync(dir, { recursive: true })
require('esbuild').buildSync({
  entryPoints: ['src/main.ts'],
  outfile: 'dist/geekworm-mail.cjs',
  bundle: true,
  platform: 'node',
  target: 'node24',
  define: { VERSION: JSON.stringify(version) },
})
writeFileSync(
  'build/sea.json',
  JSON.stringify({
    main: 'dist/geekworm-mail.cjs',
    output: 'dist/geekworm-mail.exe',
    disableExperimentalSEAWarning: true,
  }),
)
execFileSync('node_modules/node-win-x64/bin/node.exe', ['--build-sea=build/sea.json'], {
  stdio: 'inherit',
})
for (const file of ['geekworm-mail.exe', 'geekworm-mail.cjs']) {
  const hash = require('node:crypto').createHash('sha256').update(require('node:fs').readFileSync('dist/' + file)).digest('hex')
  writeFileSync('dist/' + file + '.sha256', hash + '  ' + file + '\n')
}