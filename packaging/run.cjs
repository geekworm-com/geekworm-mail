// Keep platform-specific compilers and test suites independent.
const { execFileSync } = require('node:child_process')
const platform = process.platform === 'darwin' ? 'macos' : 'windows'
execFileSync(process.execPath, [process.env.npm_execpath, 'run', process.argv[2] + ':' + platform], {
  stdio: 'inherit',
})
