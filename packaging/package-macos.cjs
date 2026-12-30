// Publish the exact archive exercised by tests/install-macos.mjs.
const fs = require('node:fs')
const { join } = require('node:path')
const { version } = require('../package.json')

const archive = join('dist', 'Geekworm-Mail-' + version + '-macos.zip')
fs.mkdirSync('dist', { recursive: true })
try {
  fs.copyFileSync('build/macos/package.zip', archive, fs.constants.COPYFILE_EXCL)
} catch (error) {
  if (error.code !== 'EEXIST') throw error
  throw new Error('同版本正式包已存在，未覆盖 ' + archive)
}
console.log(archive)
