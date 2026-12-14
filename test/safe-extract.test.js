const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { buffer } = require('node:stream/consumers')
const { execFileSync } = require('node:child_process')
const { test } = require('node:test')
const yazl = require('yazl')
const extract = require('../scripts/safe-extract')

function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hello-pear-extract-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  async function archive(entries) {
    const file = path.join(root, 'artifact.zip')
    const zip = new yazl.ZipFile()
    const contents = buffer(zip.outputStream)
    const replacements = []
    for (const [index, [name, kind, content = '']] of entries.entries()) {
      const unsafe =
        name.startsWith('/') ||
        name.includes('\\') ||
        name.split('/').includes('..') ||
        /^[a-z]:/i.test(name)
      const stored = unsafe ? String(index).padStart(Buffer.byteLength(name), 'x') : name
      const mode = {
        file: 0o100755,
        symlink: 0o120777,
        device: 0o020600,
        directory: 0o040755
      }[kind]
      if (kind === 'directory') zip.addEmptyDirectory(stored, { mode })
      else zip.addBuffer(Buffer.from(content), stored, { mode })
      if (unsafe) replacements.push([Buffer.from(stored), Buffer.from(name)])
    }
    zip.end()
    const bytes = await contents
    for (const [before, after] of replacements) {
      let count = 0
      for (
        let offset = bytes.indexOf(before);
        offset !== -1;
        offset = bytes.indexOf(before, offset + after.length)
      ) {
        after.copy(bytes, offset)
        count++
      }
      assert.equal(count, 2, 'Mutate both ZIP filename fields')
    }
    fs.writeFileSync(file, bytes)
    return file
  }
  async function reject(entries) {
    const output = path.join(root, 'output')
    await assert.rejects(extract(await archive(entries), output))
    assert.equal(fs.existsSync(output), false)
  }
  return { root, archive, reject }
}

test('preserves framework links and executable permissions', async (t) => {
  const { root, archive } = workspace(t)
  const entries = [
    [
      'HelloPear.app/Frameworks/Example.framework/Example',
      'symlink',
      'Versions/Current/Example'
    ],
    ['HelloPear.app/Frameworks/Example.framework/Versions/Current', 'symlink', 'A'],
    ['HelloPear.app/Frameworks/Example.framework/Versions/A/Example', 'file', 'binary'],
    [
      'HelloPear.app/Frameworks/Example.framework/Versions/A/Resources/link',
      'symlink',
      '../Example'
    ]
  ]
  const output = path.join(root, 'output')
  await extract(await archive(entries), output)
  const binary = path.join(output, entries[0][0])
  assert.equal(fs.lstatSync(binary).isSymbolicLink(), true)
  assert.equal(fs.readFileSync(binary, 'utf8'), 'binary')
  assert.equal(fs.statSync(binary).mode & 0o777, 0o755)
})

test('rejects traversal, absolute, backslash and control-character paths', async (t) => {
  const { reject } = workspace(t)
  for (const name of [
    '../escape',
    '/absolute',
    'app/../../escape',
    'app\\escape',
    'C:/escape',
    'app/line\nbreak'
  ]) {
    await reject([[name, 'file', 'payload']])
  }
})

test('rejects escaping and dangling symlink targets', async (t) => {
  const { reject } = workspace(t)
  for (const target of ['../../escape', '/outside', 'C:/outside', '..\\outside', 'missing']) {
    await reject([['app/link', 'symlink', target]])
  }
})

test('never changes or chmods an existing external file', async (t) => {
  const { root, reject } = workspace(t)
  const outside = path.join(root, 'secret')
  fs.writeFileSync(outside, 'keep', { mode: 0o600 })
  await reject([
    ['app/link', 'symlink', '../../secret'],
    ['app/regular', 'file', 'payload']
  ])
  assert.equal(fs.readFileSync(outside, 'utf8'), 'keep')
  assert.equal(fs.statSync(outside).mode & 0o777, 0o600)
})

test('rejects symlink parents regardless of member order', async (t) => {
  const { reject } = workspace(t)
  const entries = [
    ['app/link', 'symlink', 'other'],
    ['app/link/file', 'file', 'payload']
  ]
  await reject(entries)
  await reject(entries.toReversed())
})

test('rejects escaping symlink chains and cycles', async (t) => {
  const { reject } = workspace(t)
  for (const alias of ['a', 'A']) {
    await reject([
      [alias, 'symlink', '.'],
      ['b', 'symlink', 'a/../outside']
    ])
  }
  await reject([
    ['a', 'symlink', 'b'],
    ['b', 'symlink', 'a']
  ])
})

test('rejects files used as parents and normalized duplicate paths', async (t) => {
  const { reject } = workspace(t)
  await reject([
    ['app', 'file', 'payload'],
    ['app/file', 'file', 'payload']
  ])
  for (const [first, second] of [
    ['app/file', './app/file'],
    ['App/file', 'app/file'],
    ['app/é', 'app/e\u0301'],
    ['app/ß', 'app/SS']
  ]) {
    await reject([
      [first, 'file', 'first'],
      [second, 'file', 'second']
    ])
  }
})

test('rejects devices', async (t) => {
  const { reject } = workspace(t)
  await reject([['device', 'device', '']])
})

test('preserves an existing nonempty destination and rejects a linked destination', async (t) => {
  const { root, archive } = workspace(t)
  const file = await archive([['file', 'file', 'payload']])
  const output = path.join(root, 'output')
  fs.mkdirSync(output)
  fs.writeFileSync(path.join(output, 'existing'), 'keep')
  await assert.rejects(extract(file, output))
  assert.equal(fs.readFileSync(path.join(output, 'existing'), 'utf8'), 'keep')
  const link = path.join(root, 'link')
  fs.symlinkSync(output, link, 'dir')
  await assert.rejects(extract(file, link))
})

test('rejects embedded NUL in ZIP filenames', async (t) => {
  const { reject } = workspace(t)
  await reject([['app/\0file', 'file', 'payload']])
})

test('allows repeated traversal of an internal link', async (t) => {
  const { root, archive } = workspace(t)
  const output = path.join(root, 'output')
  await extract(
    await archive([
      ['data/file', 'file', 'payload'],
      ['current', 'symlink', 'data'],
      ['link', 'symlink', 'current/../current/file']
    ]),
    output
  )
  assert.equal(fs.readFileSync(path.join(output, 'link'), 'utf8'), 'payload')
})

test('keeps app directories traversable under a private umask', async (t) => {
  const { root, archive } = workspace(t)
  const file = await archive([['HelloPear.app/HelloPear', 'file', 'binary']])
  const output = path.join(root, 'output')
  const previous = process.umask(0o077)
  try {
    await extract(file, output)
  } finally {
    process.umask(previous)
  }
  assert.equal(fs.statSync(path.join(output, 'HelloPear.app')).mode & 0o777, 0o755)
})

test('rejects a damaged ZIP', async (t) => {
  const { root, archive } = workspace(t)
  const file = await archive([['data', 'file', 'payload']])
  fs.truncateSync(file, 12)
  await assert.rejects(extract(file, path.join(root, 'output')))
  assert.equal(fs.existsSync(path.join(root, 'output')), false)
})

test(
  'extracts an xcarchive packaged by ditto',
  { skip: process.platform !== 'darwin' },
  (t) => {
    const { root } = workspace(t)
    const app = 'Release.xcarchive/Products/Applications/Hello Pear.app'
    const framework = path.join(app, 'Frameworks/Example.framework')
    fs.mkdirSync(path.join(root, framework, 'Versions/A'), { recursive: true })
    fs.writeFileSync(path.join(root, app, 'HelloPear'), 'fixture executable', { mode: 0o755 })
    fs.writeFileSync(path.join(root, framework, 'Versions/A/Example'), 'fixture framework')
    fs.symlinkSync('Versions/A/Example', path.join(root, framework, 'Example'))
    execFileSync(
      '/usr/bin/ditto',
      ['-c', '-k', '--keepParent', 'Release.xcarchive', 'Release.xcarchive.zip'],
      { cwd: root }
    )
    execFileSync(
      process.execPath,
      [require.resolve('../scripts/safe-extract'), 'Release.xcarchive.zip', 'unpacked'],
      { cwd: root }
    )
    const output = path.join(root, 'unpacked')
    assert.equal(fs.statSync(path.join(output, app, 'HelloPear')).mode & 0o777, 0o755)
    assert.equal(fs.readlinkSync(path.join(output, framework, 'Example')), 'Versions/A/Example')
    assert.equal(
      fs.readFileSync(path.join(output, framework, 'Example'), 'utf8'),
      'fixture framework'
    )
  }
)
