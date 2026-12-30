// Build with a matching version of Node.js. Never inject into the host executable.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { buildSync } = require('esbuild')
const { inject } = require('postject')
process.chdir(path.join(__dirname, '..'))
const binary = process.argv[2] || process.execPath
const win = /\.exe$/i.test(binary)
const output = 'dist/Raha' + (win ? '.exe' : '')
fs.mkdirSync('dist', { recursive: true })
buildSync({
  entryPoints: ['app.mjs'],
  platform: 'node',
  target: 'node24',
  bundle: true,
  format: 'cjs',
  outfile: 'dist/bundle.cjs',
  define: { 'import.meta.url': 'undefined' },
})
const assets = Object.fromEntries(
  ['index.html', 'main.js', 'style.css', 'Vazirmatn.woff2'].map((f) => [f, 'ui/' + f]),
)
fs.writeFileSync(
  'dist/sea.json',
  JSON.stringify({
    main: 'dist/bundle.cjs',
    output: 'dist/sea.blob',
    disableExperimentalSEAWarning: true,
    useSnapshot: false,
    useCodeCache: false,
    assets,
  }),
)
execFileSync(process.execPath, ['--experimental-sea-config', 'dist/sea.json'])
const buf = fs.readFileSync(binary)
if (win) {
  const pe = buf.readUInt32LE(60)
  if (buf.readUInt16LE(pe + 24) !== 0x20b) throw Error('expected 64-bit PE')
  const certificateDirectory = pe + 24 + 112 + 32
  const pos = buf.readUInt32LE(certificateDirectory),
    len = buf.readUInt32LE(certificateDirectory + 4)
  if (pos && pos + len !== buf.length) throw Error('unexpected PE layout')
  buf.fill(0, certificateDirectory, certificateDirectory + 8)
  fs.writeFileSync(output, pos ? buf.subarray(0, pos) : buf)
} else fs.writeFileSync(output, buf, { mode: 0o755 })
inject(output, 'NODE_SEA_BLOB', fs.readFileSync('dist/sea.blob'), {
  sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
})
  .then(() => {
    const result = fs.readFileSync(output)
    if (
      !result.includes('NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2:1') ||
      !result.includes(fs.readFileSync('dist/sea.blob'))
    )
      throw Error('SEA verification failed')
    console.log('Verified embedded application:', output)
  })
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
