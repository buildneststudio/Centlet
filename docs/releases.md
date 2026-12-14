# Publishing a release

The default `compose.yaml` works from a source checkout. Release installers use a prebuilt image. Both paths use the same database, private directory and services.

## Before sharing the source

1. Review the [AGPL v3 license](../LICENSE) and [source distribution instructions](self-hosting.md#providing-source-for-a-custom-build). Keep the Centlet copyright notice and the third-party notices under `app/public/assets/`.
2. Review `git status --short`, `git diff --cached --stat` and `git ls-files`. Include `.env.example`, `.github/`, `app/.dockerignore`, `app/package-lock.json` and `app/server/audit.sql`. Keep private settings, keys, storage, logs, database dumps and account exports out of Git. Check custom storage paths and any existing history too.
3. Run [the tests](testing.md) and follow the [quick start](../README.md#quick-start) from a fresh checkout with an isolated database. To share source as a ZIP, use `git archive --format=zip --prefix=Centlet/ -o Centlet-source.zip HEAD` after reviewing the commit. A ZIP of a running installation can contain private data.

## Build the release

1. Push the reviewed source to GitHub, including `.github/workflows/release.yml`. With Actions enabled, pull requests and pushes to `main` run the checks.
2. Set the same version in `app/package.json` and the root entries of `app/package-lock.json`. From a reviewed commit, push the matching tag, such as `v0.1.0`. The workflow uses GitHub’s temporary token. Keep personal tokens and Centlet credentials out of the repository.
3. Check the **Check and release Centlet** run. It tests startup and account isolation, creates `Centlet-source.zip` from the tagged commit and prepares a draft GitHub release.
4. Review both ZIPs and `SHA256SUMS` before publishing the draft. Check that **Source code** in the app downloads the same archive as `Centlet-source.zip` in the release.

### Private testing

For a private repository, **Centlet.zip** contains the Linux AMD64 image, Compose file, scripts and guides. The image stays in the release archive. Extract the ZIP and start Docker. On Windows, double-click **scripts → Start Centlet.bat**. In a terminal, run `docker image load -i centlet.tar` followed by `docker compose up -d --wait`. For ARM64, extract **Centlet-source.zip** and follow the [quick start](../README.md#quick-start).

### Public distribution

For a public repository, the workflow publishes AMD64 and ARM64 images to GitHub Container Registry. The generated Compose file references the exact image digest. Verify package visibility in GitHub Packages and test an anonymous download on a clean machine. A public repository can have a private package.

Share **Centlet.zip** with Windows users. Terminal users can download just **compose.yaml** and run `docker compose up -d --wait` with a recent Docker Compose plugin. On macOS and Linux the local inbox command is `docker compose exec -T --user node web node server/inbox.js`.

A published package does not make a running installation public. The default listener remains on localhost. Follow the [hosting guide](self-hosting.md) before allowing real sign-ups.

## Local packaging

For a server that builds its own image, run `node scripts/package.cjs source Centlet` from the project root. Copy the new folder to the server. It contains the runtime sources and a blank `.env` generated from the template. Keep any existing server settings and storage separate when updating. Extract updates into a fresh folder to avoid overwriting your settings.

`node scripts/package.cjs <image> <new-directory>` prepares the installer. Use a GitHub Container Registry reference pinned by SHA-256 digest, or a local tag in the form `centlet:local-0123456789ab`. A local bundle must also include `centlet.tar` created with `docker image save` from that exact tag. Only include the image. Keep database dumps, keys and application settings out of release artifacts.
