# Contributing

You need [Bun](https://bun.sh) and [Node](https://nodejs.org/) 22.18+, 24.11+ or 26+.

```sh
bun install
bun run dev          # an interactive demo with live controls
bun run format       # fix the formatting
bun run check        # formatting, lint and types
bun run test         # unit tests
bun run test:package # what npm would publish
bun run test:e2e     # browser tests in Chromium
bun run test:e2e:all # browser tests in every browser
bun run verify       # all the checks and tests
```

Run `check` and `test` as you work, and `verify` before sending a change.

- `src/core` is the library. The other files in `src` are the framework adapters, which only pass settings to it.
- `demo` is the website. `bun run --cwd demo preview:render` remakes the README's GIF and the site's link preview. It needs ffmpeg.
- `playground` has small apps for each build tool and framework. The `-oldest` ones only hold the oldest versions we support, which must match `peerDependencies`.
- `tests` has the unit, package, browser and device tests.

## Browser tests

Run `bunx playwright install` once. The browser tests pack the library, install the build tools from `bun.lock` in a temporary workspace, and build the playgrounds there. The full suite takes a few minutes.

`test:e2e:all` uses Chromium and Firefox, and on a Mac also WebKit, the engine in Safari. To test in just one:

```sh
bun run test:e2e:all --project="*webkit"
```

For a quicker run, set `SNOWFIELD_APP` to a name from [apps.ts](tests/e2e/apps.ts). Only that app is prepared and served. The plain HTML app runs both the rendering and worker tests.

```sh
SNOWFIELD_APP=html bun run test:e2e:all --project="html webkit" -g "through a resize"
```

After changing only tests, reuse the last build with `SNOWFIELD_APP=html bunx playwright test --project="html webkit"`. Run `test:e2e:all` again after changing the library, playgrounds or dependencies. Runs share a temporary directory and ports, so run one suite at a time.

For a failure, look in `test-results` for a screenshot and a trace. Open the trace with `bunx playwright show-trace <path-to-trace.zip>`. The `snow` attachment includes the rendering mode, canvas sizes and last pixel sample when available.

We test both Vite 7 and 8 because they handle worker files differently.

CI runs everything on each pull request and push to `main`, in Chromium and Firefox on Linux and in WebKit on a Mac.

## Phones and tablets

To check a browser Playwright can't drive, such as Safari on an iPhone, run this with an address of your computer that the other device can reach. Then open the link it prints on that device:

```sh
bun run test:device 192.168.1.20
```

Only do this on a network you trust: while it runs, others on it can open the test apps too.

## Commit messages

Start with the area you changed, then say what the commit does:

```
core: draw on the page in Safari
readme: explain where to put the snow
```

- Areas are `core`, `react`, `vue`, `svelte`, `solid`, `adapters` for several of those, `demo`, `playground`, `tests`, `ci`, `release`, `readme`, `docs` and `deps`. Use the main one if there are several, or none if nothing fits.
- Write the rest in lowercase, as an instruction: "add", not "added" or "adds".
- Leave out types such as `feat` and `fix`. The area says more, as [this post explains](https://sumnerevans.com/posts/software-engineering/stop-using-conventional-commits/).
- Most commits need no body. Add one only for a reason the diff doesn't show, such as what was going wrong, in a sentence or two. Don't describe the change or repeat the first line.
- For a breaking change, add a line to the body that starts with `Breaking:` and says what to do about it.

`bun run release` writes its own message, such as "Release v0.1.0".

## Releasing

You need write access to this repository and to the package on npm, where your account must use two-factor authentication. You also need the [GitHub CLI](https://cli.github.com), logged in.

1. From an up-to-date `main` with no uncommitted changes, run:

   ```sh
   bun run release
   ```

   This waits for CI to pass on the latest commit, asks for the new version, then commits, tags and pushes. It also opens a GitHub release filled in with the commits since the last one. Save it as a draft and cut it down to what users need to know.

2. Wait for the [release workflow](.github/workflows/release.yml), which the tag starts. Once CI has passed on the same commit, it [stages](https://docs.npmjs.com/staged-publishing) the package on npm. Nobody can install a staged version.

   If CI fails, nothing is staged. If it was only a hiccup, re-run its failed jobs on GitHub, then the release workflow.

3. Log in with `npm login`, then find the staged version and check it:

   ```sh
   npm stage list snowfield
   npm stage view <stage-id>
   npm stage download <stage-id> # the package itself, to try in a project
   ```

4. Approve it, which makes it public, or reject it:

   ```sh
   npm stage approve <stage-id>
   npm stage reject <stage-id>
   ```

5. Publish the GitHub release, or delete the draft if you rejected the version.

Reject versions you won't ship, so nobody approves an old one by mistake. To fix a rejected version, release the next one instead of moving its tag.

For a dry run that sends nothing to npm:

```sh
gh workflow run release.yml
```

### npm access

The workflow signs in to npm as a [trusted publisher](https://docs.npmjs.com/trusted-publishers), so there is no token to store. It can stage versions but not approve them. To see the connection, or to set it up again after renaming the workflow or the repository:

```sh
npm trust list snowfield
npm trust revoke snowfield --id <trust-id>
npm trust github snowfield --file release.yml --allow-stage-publish
```

npm reads the repository from `package.json`, so update that first if it was renamed. A new connection expires unless it's used within two days.
