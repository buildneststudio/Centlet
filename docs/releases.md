# Publishing a release

[v0.2.5 · Faster saves and a simpler backup manager](releases/v0.2.5.md) · [v0.2.4 · Verified backups and Excel transfers](releases/v0.2.4.md) · [v0.2.3 · External PostgreSQL](releases/v0.2.3.md) · [v0.2.2 · Transactions, warranties and reports](releases/v0.2.2.md) · [All releases](https://github.com/buildneststudio/Centlet/releases)

The root `compose.yaml` uses the published Docker image. Release installers use a fixed version. For local development, add `-f compose.yaml -f app/compose.build.yaml` to the Compose command. All three paths share the same storage layout.

## Docker updates

On a public repository, each push to `main` runs tests and builds a Linux image for AMD64 and ARM64. A pull request only runs the checks. The workflow uses its own short-lived token for GitHub Container Registry. Never put a registry token in Centlet’s `.env`.

The workflow pulls the new image by digest, starts it with a disposable database, verifies the bundled source and exercises accounts. Only a successful run for the current head of `main` moves `ghcr.io/buildneststudio/centlet:latest`. Each build also has a `sha-<full commit ID>` tag. A local commit needs to be pushed to GitHub to trigger a build.

The README image counter uses the public [package total](https://github.com/buildneststudio/Centlet/pkgs/container/centlet). **Refresh image downloads** checks it daily and updates only `image-downloads.svg` on the `badges` branch. If GitHub changes its page or the request fails, the last verified count stays visible. You can run the workflow manually after a release.

For the first publication, check package visibility in GitHub Packages. Use a signed-out client to verify both [setup files](../README.md#quick-start) and `docker compose pull`. A public repository can have a private package. Review configuration and storage compatibility before merging future changes.

## Before sharing the source

1. Review the [AGPL v3 license](../LICENSE) and [source distribution instructions](self-hosting.md#providing-source-for-a-custom-build). Keep the Centlet copyright notice and the third-party notices under `app/public/assets/`.
2. Review `git status --short`, `git diff --cached --stat` and `git ls-files`. Include `.env.example`, `.github/`, `app/.dockerignore`, `app/package-lock.json` and `app/server/audit.sql`. Keep private settings, keys, storage, logs, database dumps and account exports out of Git. Check custom storage paths and any existing history too.
3. Run [the tests](testing.md) and follow the [quick start](../README.md#quick-start) from a fresh checkout with an isolated database. To share source as a ZIP, use `git archive --format=zip --prefix=Centlet/ -o Centlet-source.zip HEAD` after reviewing the commit. A ZIP of a running installation can contain private data.

## Build the release

1. Push the reviewed source to GitHub, including `.github/workflows/release.yml`. With Actions enabled, pull requests and pushes to `main` run the checks.
2. Set the same version in `app/package.json` and the root entries of `app/package-lock.json`. From a reviewed commit, push the matching tag, such as `v0.1.0`. The workflow uses GitHub’s temporary token. Keep personal tokens and Centlet credentials out of the repository.
3. Check the **Check and release Centlet** run. It tests startup and account isolation, creates `Centlet-source.zip` from the tagged commit and prepares a draft GitHub release.
4. Review the ZIPs and `SHA256SUMS` before publishing the draft. Check that **Source code** in the app downloads the same archive as `Centlet-source.zip` in the release.

### Private testing

For a private repository, **Centlet.zip** contains the Linux AMD64 image, Compose file, scripts and guides. The image stays in the release archive. Extract the ZIP and start Docker. On Windows, double-click **scripts → Start Centlet.bat**. In a terminal, run `docker image load -i centlet.tar` followed by `docker compose up -d --wait`. For ARM64, extract **Centlet-source.zip** and follow the [quick start](../README.md#quick-start).

### Public distribution

For a public repository, a tag such as `v0.1.0` publishes both `0.1.0` and `v0.1.0` for the tagged commit and prepares a draft with a Compose file pinned by digest. To publish Docker images for an existing GitHub release, use **Actions → Check and release Centlet → Run workflow** on `main` and enter its existing tag. This leaves `latest` and the existing GitHub release unchanged.

The README links to **Centlet-Docker.zip** on the latest public release. It contains the registry `compose.yaml` tracking `latest` and a blank `.env` copied from the validated `.env.example`. Verify that both files are present. **Centlet.zip** includes the scripts and uses the fixed release image.

A published package does not make a running installation public. The default listener remains on localhost. Follow the [hosting guide](self-hosting.md) before allowing real sign-ups.

## Local packaging

For a server that builds its own image, run `node scripts/package.cjs source Centlet` from the project root. Copy the new folder to the server. It contains the runtime sources and a blank `.env` generated from the template. Keep any existing server settings and storage separate when updating. Extract updates into a fresh folder to avoid overwriting your settings.

`node scripts/package.cjs <image> <new-directory>` prepares the installer. Use a GitHub Container Registry reference pinned by SHA-256 digest, or a local tag in the form `centlet:local-0123456789ab`. A local bundle must also include `centlet.tar` created with `docker image save` from that exact tag. Only include the image. Keep database dumps, keys and application settings out of release artifacts.
