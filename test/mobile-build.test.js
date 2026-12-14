const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { test } = require('node:test')

const script = path.resolve(__dirname, '../scripts/mobile/prepare-build.js')

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hello-pear-mobile-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const env = {
    ...process.env,
    RUNNER_TEMP: path.join(directory, 'runner'),
    GITHUB_RUN_NUMBER: '42',
    GITHUB_RUN_ATTEMPT: '2',
    SOURCE_REPOSITORY: 'example/mobile',
    SOURCE_REF: 'main',
    SOURCE_COMMIT: 'a'.repeat(40),
    GITHUB_REPOSITORY: 'example/builder',
    GITHUB_RUN_ID: '1234'
  }
  const config = {
    expo: {
      name: 'Hello Pear',
      ios: { bundleIdentifier: 'com.example.hello-pear', buildNumber: '1' },
      android: { package: 'com.example.hello_pear', versionCode: 1 }
    }
  }
  const manifest = path.join(directory, 'app.json')
  const metadata = path.join(env.RUNNER_TEMP, 'packages', 'build-metadata.json')
  fs.writeFileSync(manifest, JSON.stringify(config))
  const pkg = path.join(directory, 'package.json')
  fs.writeFileSync(pkg, JSON.stringify({ version: '1.2.3' }))
  fs.writeFileSync(
    path.join(directory, 'app.config.js'),
    'throw new Error("Source config executed")'
  )
  const run = (platform, overrides = {}) =>
    spawnSync(process.execPath, [script], {
      cwd: directory,
      env: { ...env, BUILD_PLATFORM: platform, ...overrides },
      encoding: 'utf8'
    })
  return { config, env, manifest, metadata, pkg, run }
}

for (const platform of ['ios', 'android']) {
  test(`prepares ${platform} app config and release metadata`, (t) => {
    const { config, env, manifest, metadata, run } = fixture(t)
    const result = run(platform)
    assert.equal(result.status, 0, result.stderr)
    const ios = platform === 'ios'
    if (ios) config.expo.ios.buildNumber = '4202'
    else config.expo.android.versionCode = 4202
    assert.deepEqual(JSON.parse(fs.readFileSync(manifest)), config)
    assert.deepEqual(JSON.parse(fs.readFileSync(metadata)), {
      platform,
      applicationId: ios ? 'com.example.hello-pear' : 'com.example.hello_pear',
      version: '1.2.3',
      buildNumber: '4202',
      ...(!ios && { versionCode: 4202 }),
      repository: env.SOURCE_REPOSITORY,
      ref: env.SOURCE_REF,
      commit: env.SOURCE_COMMIT,
      buildRepository: env.GITHUB_REPOSITORY,
      runId: env.GITHUB_RUN_ID
    })
  })
}

test('rejects invalid build counters, release versions and platforms', (t) => {
  const { config, manifest, metadata, pkg, run } = fixture(t)
  for (const overrides of [
    { GITHUB_RUN_NUMBER: '0' },
    { GITHUB_RUN_NUMBER: '21000000' },
    { GITHUB_RUN_ATTEMPT: '0' },
    { GITHUB_RUN_ATTEMPT: '100' },
    { BUILD_PLATFORM: 'web' }
  ]) {
    assert.notEqual(run('ios', overrides).status, 0)
  }
  for (const version of ['1.2', '1.2.3-rc.1', '01.2.3', '1.2.1000']) {
    fs.writeFileSync(pkg, JSON.stringify({ version }))
    assert.notEqual(run('ios').status, 0)
  }
  assert.deepEqual(JSON.parse(fs.readFileSync(manifest)), config)
  assert.equal(fs.existsSync(metadata), false)
})

test('requires a platform-specific ID and rejects anonymous Expo defaults', (t) => {
  const { config, manifest, metadata, run } = fixture(t)
  for (const [platform, applicationId] of [
    ['ios', 'com.anonymous.hello-pear'],
    ['ios', 'com.example.hello_pear'],
    ['android', 'com.anonymous.hellopear'],
    ['android', 'com.example.hello-pear']
  ]) {
    const key = platform === 'ios' ? 'bundleIdentifier' : 'package'
    config.expo[platform][key] = applicationId
    fs.writeFileSync(manifest, JSON.stringify(config))
    assert.match(run(platform).stderr, /Set a registered .* application ID/)
    assert.deepEqual(JSON.parse(fs.readFileSync(manifest)), config)
  }
  assert.equal(fs.existsSync(metadata), false)
})
