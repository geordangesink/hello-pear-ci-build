# hello-pear-ci-build

GitHub Actions builders for apps based on the Hello Pear templates. Each workflow checks out the selected app repository, resolves the requested ref to one commit, and builds every platform from that commit.

| Workflow | Platforms | Downloadable artifacts |
| --- | --- | --- |
| [Build Electron](.github/workflows/build-electron.yml) | Linux and macOS x64/arm64, Windows x64 | Linux AppImage, Snap and Flatpak tarball, macOS DMG, Windows portable ZIP |
| [Build Headless](.github/workflows/build-headless.yml) | Linux, macOS and Windows x64/arm64 | Standalone binaries and a combined `bare-by-arch` or `daemon-by-arch` deployment archive |
| [Build Mobile](.github/workflows/build-react-native.yml) | iOS and Android | `mobile-stage` OTA payload and `mobile-source-metadata`. Optional native builds, signing and [test track submissions](RELEASING.md) |

## Run a build

Open **Actions**, select a builder, then choose **Run workflow**. The form prefills `repository` with the matching `holepunchto/hello-pear-*` app and `ref` with `main`. Edit either field to build a different source.

**Build Headless** defaults to `holepunchto/hello-pear-bare`. To build Daemon, set `repository` to `holepunchto/hello-pear-daemon`.

Leave `upgrade-key` blank to use `upgrade` or `upgrade.dev` from the app’s `package.json`. For a stock template with a placeholder, enter the public `pear://` link from `pear touch`.

Download the results from **Artifacts** on the workflow run. The Bare and Daemon deployment archives preserve executable permissions. For a raw Linux or macOS binary or a Linux AppImage downloaded individually, run `chmod +x` before launching it. Builds use read-only repository access.

In **Build Mobile**, enable `native` for unsigned builds, `sign` for signed downloads or `publish` to submit to TestFlight and Google Play internal testing. Each option includes the preceding steps. [Set up mobile releases](RELEASING.md) before signing or publishing.

## Private Electron and Mobile repositories

Use a private builder for private source. These workflows upload the source archive as a run artifact.

Add a read-only deploy key to the app repository. In the builder’s **Settings → Secrets and variables → Actions**, set the repository variable to the full `owner/name` (for example, `acme/desktop`) and store the private key as the corresponding secret.

| Workflow | Repository variable | Secret |
| --- | --- | --- |
| Build Electron | `PEAR_ELECTRON_SOURCE_REPOSITORY` | `PEAR_ELECTRON_SOURCE_SSH_KEY` |
| Build Mobile | `PEAR_REACT_NATIVE_SOURCE_REPOSITORY` | `PEAR_REACT_NATIVE_SOURCE_SSH_KEY` |

Enter the same `owner/name` in the workflow’s `repository` field to use the key. The form defaults stay unchanged. If the variable is unset, the key applies only to `hello-pear-electron` or `hello-pear-react-native`, respectively, under the same owner as the repository where the run starts. Other repositories use the workflow token.

For a reusable workflow, set the variable in the calling repository and pass the matching secret to the builder.

## Call a builder from an app

This example builds a tagged commit using the app’s repository token and the upgrade link in `package.json`. If you copy the builder template, use your copy's owner and repository in `uses`.

```yaml
name: Build tagged app

on:
  push:
    tags: ['v*']

permissions:
  contents: read

jobs:
  build:
    uses: holepunchto/hello-pear-ci-build/.github/workflows/build-headless.yml@main
    with:
      repository: ${{ github.repository }}
      ref: ${{ github.sha }}
```
