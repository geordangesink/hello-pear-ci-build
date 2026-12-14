# hello-pear-ci-build

GitHub Actions builders for apps based on the Hello Pear templates. Each workflow checks out the selected app repository, resolves the requested ref to one commit, and builds every platform from that commit.

| Workflow | Platforms | Downloadable artifacts |
| --- | --- | --- |
| [Build Electron](.github/workflows/build-electron.yml) | Linux and macOS x64/arm64, Windows x64 | Linux AppImage, Snap and Flatpak tarball, macOS DMG, Windows portable ZIP |
| [Build Bare](.github/workflows/build-bare.yml) | Linux, macOS and Windows x64/arm64 | Standalone binaries and a combined `bare-by-arch` deployment archive |
| [Build Daemon](.github/workflows/build-daemon.yml) | Linux, macOS and Windows x64/arm64 | Standalone binaries and a combined `daemon-by-arch` deployment archive |
| [Build React Native](.github/workflows/build-react-native.yml) | iOS and Android | `mobile-stage` OTA payload and `mobile-source-metadata`. Optional native builds, signing and [test track submissions](RELEASING.md) |

## Run a build

Open **Actions**, select a builder, then choose **Run workflow**. Leave `repository` and `ref` blank to build the matching `holepunchto/hello-pear-*` app on `main`. To change those defaults for all four builders, set the Actions repository variables `PEAR_SOURCE_OWNER` and `PEAR_SOURCE_REF`. An explicit `repository` or `ref` overrides its default independently.

Set `upgrade-key` to the public `pear://` drive link the app should use for updates. When that input is blank, the builder uses its Actions variable (`PEAR_BARE_UPGRADE_KEY`, `PEAR_DAEMON_UPGRADE_KEY`, `PEAR_ELECTRON_UPGRADE_KEY` or `PEAR_REACT_NATIVE_UPGRADE_KEY`), then falls back to `upgrade` or `upgrade.dev` in the source `package.json`. The stock templates ship with a placeholder. Use `pear touch` to create a drive if your app needs one.

Download the results from **Artifacts** on the workflow run. The Bare and Daemon deployment archives preserve executable permissions. For a raw Linux or macOS binary or a Linux AppImage downloaded individually, run `chmod +x` before launching it. Builds use read-only repository access.

For React Native, enable `native` for unsigned builds, `sign` for signed downloads or `publish` to submit to TestFlight and Google Play internal testing. Each option includes the preceding steps. [Set up mobile releases](RELEASING.md) before signing or publishing.

For central builds of a private Electron or React Native app, add a read-only deploy key to the source repository and store its private key in the builder's Actions secrets as `PEAR_ELECTRON_SOURCE_SSH_KEY` or `PEAR_REACT_NATIVE_SOURCE_SSH_KEY`, respectively. Each key applies only to its matching `hello-pear-*` repository under the configured owner. Other repositories use the workflow token. Electron and React Native platform jobs build from the run's source archive. Use a private builder when that archive contains private source.

## Call a builder from an app

This example builds a tagged commit from the app's own workflow with its repository token. A reusable workflow reads the caller's repository variables. If you copy the builder template, use your copy's owner and repository in `uses`.

```yaml
name: Build tagged app

on:
  push:
    tags: ['v*']

permissions:
  contents: read

jobs:
  build:
    uses: holepunchto/hello-pear-ci-build/.github/workflows/build-bare.yml@main
    with:
      repository: ${{ github.repository }}
      ref: ${{ github.sha }}
```
