const fs = require('node:fs')
const { execFileSync } = require('node:child_process')

// Compile the Windows resources before esbuild resolves their JSON imports.
module.exports = function buildWindows(version) {
  const csc = require('node:path').join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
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
  return fs.readFileSync('packaging/runtime.cjs','utf8') + `
{
  const runtime = inspectMailRuntime()
  if (runtime.code !== 'OK') {
    console.error(runtime.code + ': Geekworm Mail requires Windows x64 Node.js 22.23.4+ with SQLite and FTS5. See INSTALL.md or https://nodejs.org/en/download')
    process.exit(1)
  }
}
`
}
