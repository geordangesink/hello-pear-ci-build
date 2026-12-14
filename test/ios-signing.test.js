const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { test } = require('node:test')
const plist = require('plist')
const prepareIOSSigning = require('../scripts/mobile/prepare-ios-signing')

function fixture(t) {
  const artifacts = fs.mkdtempSync(path.join(os.tmpdir(), 'hello-pear-ios-'))
  t.after(() => fs.rmSync(artifacts, { recursive: true, force: true }))
  const signing = path.join(artifacts, 'signing')
  fs.mkdirSync(signing)
  const archive = path.join(artifacts, 'archive/Release.xcarchive')
  const app = path.join(archive, 'Products/Applications/Hello Pear.app')
  const framework = path.join(app, 'Frameworks/Test.framework')
  fs.mkdirSync(framework, { recursive: true })
  fs.writeFileSync(path.join(framework, 'Test'), Buffer.from('cffaedfe', 'hex'))
  fs.writeFileSync(path.join(app, 'HelloPear'), Buffer.from('cffaedfe', 'hex'))
  fs.writeFileSync(path.join(archive, 'Info.plist'), plist.build({ ApplicationProperties: {} }))
  fs.writeFileSync(
    path.join(artifacts, 'build-metadata.json'),
    JSON.stringify({
      applicationId: 'com.example.hello-pear',
      version: '1.2.3',
      buildNumber: '4202'
    })
  )
  const info = {
    CFBundleIdentifier: 'com.example.hello-pear',
    CFBundleShortVersionString: '1.2.3',
    CFBundleVersion: '4202',
    CFBundleExecutable: 'HelloPear'
  }
  const profile = {
    ApplicationIdentifierPrefix: ['TEAM'],
    TeamIdentifier: ['TEAM'],
    UUID: '11111111-2222-3333-4444-555555555555',
    ExpirationDate: new Date('2099-01-01T00:00:00Z'),
    DeveloperCertificates: [Buffer.from('fixture certificate')],
    Entitlements: {
      'application-identifier': 'TEAM.com.example.hello-pear',
      'com.apple.developer.team-identifier': 'TEAM',
      'get-task-allow': false
    }
  }
  const prepare = () => {
    const infoPath = path.join(app, 'Info.plist')
    fs.writeFileSync(infoPath, plist.build(info))
    if (process.platform === 'darwin')
      execFileSync('/usr/bin/plutil', ['-convert', 'binary1', infoPath])
    prepareIOSSigning(
      {
        ARTIFACT_DIR: artifacts,
        SIGNING_DIR: signing,
        APPLE_TEAM_ID: 'TEAM',
        IOS_PROVISIONING_PROFILE_BASE64: Buffer.from('fixture profile').toString('base64')
      },
      (command, args) => {
        if (command === '/usr/bin/security') {
          assert.deepEqual(args, [
            'cms',
            '-D',
            '-i',
            path.join(signing, 'profile.mobileprovision')
          ])
          return plist.build(profile)
        }
        assert.equal(command, '/usr/bin/plutil')
        assert.deepEqual(args.slice(0, 4), ['-convert', 'xml1', '-o', '-'])
        return process.platform === 'darwin'
          ? execFileSync(command, args, { encoding: 'utf8' })
          : fs.readFileSync(args[4], 'utf8')
      }
    )
  }
  return { archive, app, signing, framework, info, profile, prepare }
}

test('iOS signing decodes profile dates and signs nested code before bundles', (t) => {
  const { signing, framework, prepare } = fixture(t)
  prepare()
  const entitlements = plist.parse(
    fs.readFileSync(path.join(signing, 'Entitlements.plist'), 'utf8')
  )
  assert.equal(entitlements['application-identifier'], 'TEAM.com.example.hello-pear')
  assert.equal(entitlements['get-task-allow'], false)
  const paths = fs
    .readFileSync(path.join(signing, 'signing-paths'), 'utf8')
    .split('\0')
    .slice(0, -1)
  assert.deepEqual(paths, [path.join(framework, 'Test'), framework])
})

test('iOS signing rejects an app that does not match its metadata', (t) => {
  const { info, prepare } = fixture(t)
  info.CFBundleIdentifier = 'other.app'
  assert.throws(prepare, /does not match its build metadata/)
})

test('iOS export uses the archived app name and configured distribution profile', (t) => {
  const { archive, signing, info, profile, prepare } = fixture(t)
  prepare()
  const options = plist.parse(
    fs.readFileSync(path.join(signing, 'ExportOptions.plist'), 'utf8')
  )
  assert.equal(options.method, 'app-store-connect')
  assert.equal(options.teamID, 'TEAM')
  assert.equal(options.signingCertificate, 'Apple Distribution')
  assert.deepEqual(options.provisioningProfiles, { [info.CFBundleIdentifier]: profile.UUID })
  const { ApplicationProperties } = plist.parse(
    fs.readFileSync(path.join(archive, 'Info.plist'), 'utf8')
  )
  assert.deepEqual(ApplicationProperties, {
    ApplicationPath: 'Applications/Hello Pear.app',
    CFBundleIdentifier: info.CFBundleIdentifier,
    CFBundleShortVersionString: info.CFBundleShortVersionString,
    CFBundleVersion: info.CFBundleVersion,
    Team: 'TEAM'
  })
})

test('iOS signing rejects a profile for another app', (t) => {
  const { profile, prepare } = fixture(t)
  profile.Entitlements['application-identifier'] = 'TEAM.other.app'
  assert.throws(prepare, /does not match the iOS bundle identifier/)
})

test('iOS signing rejects a development profile', (t) => {
  const { profile, prepare } = fixture(t)
  profile.Entitlements['get-task-allow'] = true
  assert.throws(prepare, /App Store distribution profile is required/)
})

test('iOS signing rejects a profile for another team', (t) => {
  const { profile, prepare } = fixture(t)
  profile.TeamIdentifier = ['OTHER']
  assert.throws(prepare, /does not match APPLE_TEAM_ID/)
})

test('iOS signing rejects an ad hoc profile', (t) => {
  const { profile, prepare } = fixture(t)
  profile.ProvisionedDevices = ['fixture-device']
  assert.throws(prepare, /App Store distribution profile is required/)
})

test('iOS signing rejects a nested extension without its own profile', (t) => {
  const { app, prepare } = fixture(t)
  fs.mkdirSync(path.join(app, 'PlugIns', 'Share.appex'), { recursive: true })
  assert.throws(prepare, /Nested apps and extensions/)
})

test('iOS signing rejects an expired profile', (t) => {
  const { profile, prepare } = fixture(t)
  profile.ExpirationDate = new Date('2000-01-01T00:00:00Z')
  assert.throws(prepare, /Provisioning profile has expired/)
})
