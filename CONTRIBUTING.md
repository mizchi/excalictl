# Contributing to excalictl

**English** · [日本語](CONTRIBUTING.ja.md) · [README](README.md) · [CLI guide](docs/cli.md)

- **Report a bug** in [Issues](https://github.com/mizchi/excalictl/issues). For a lost arrow connection, include a small SVG or `.excalidraw` that reproduces it, the command, the expected connection, and the actual JSON report. Remove sensitive diagram data and local editor URLs. Include the CLI and Node.js versions and your OS.
- **Propose a change** in an issue if you want to extend the supported SVG subset or change how the CLI reports data loss. Show a sample input and which properties you expect to survive a round trip.
- **Submit a patch** with a [pull request](https://github.com/mizchi/excalictl/pulls) against `main`. A focused fix such as preserving an element ID can go straight to a PR. Include the failing case, the behavior after the fix, and the commands you ran.

## Local setup

Use Node.js 24.11 or later, pnpm 12 (see the `packageManager` field in [package.json](https://github.com/mizchi/excalictl/blob/main/package.json)), and [just](https://github.com/casey/just). Run these commands at the root of your checkout.

```sh
just setup
just check
pnpm exec vp test run test/command.test.ts
just cli lint examples/loop.compact.svg --profile compact --visual --strict
```

`just setup` installs dependencies from the lockfile, installs Playwright's Chromium, and builds the package. The focused test covers argument handling. `just cli` runs `src/cli.mjs` from your checkout, even if another version is on your `PATH`. The sample should report 21 editable elements, six retained connections, and no warnings. To test the built CLI, run `just build` and use `node dist/cli.js`.

## Choose checks for your change

| Change                              | What to run or inspect                                                                                                                                                                                                             |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Formatting, lint, or types          | `just check` runs [Vite+](https://viteplus.dev/guide/check). `just typecheck` checks only types. Both use the bundled tsrs on the implementation and [API type tests](https://github.com/mizchi/excalictl/blob/main/test/api.mts). |
| CLI, converters, or editor          | `just test` runs the unit and integration tests. Include a regression test for observable behavior such as IDs, preserved connections, a warning, or whether an output was written.                                                |
| Rendering or layout                 | `just visual` converts all example SVGs and checks the comparison gallery with vlmkit. Inspect `test-results/visual/index.html` and the 1280 px and 375 px screenshots. Include before-and-after images for visible changes.       |
| Slides, icons, or library items     | `just slides` and `just icons` regenerate `test-results/slides/` and `test-results/icons/`. See the [examples](docs/examples.md) for layout checks and file formats.                                                               |
| Package contents or the agent skill | `just build` produces JavaScript and type declarations in `dist/`. Use `npm pack --dry-run --ignore-scripts` to check the file list, then `npm pack` to test the archive in a separate project.                                    |
| Documentation                       | Update the matching English and Japanese pages. Follow the changed example from the directory it specifies and check links in both languages.                                                                                      |

Keep source examples in `examples/`. Build products in `dist/` and generated reports in `test-results/` and `.mutator/` are local artifacts. The [justfile](https://github.com/mizchi/excalictl/blob/main/justfile) defines the tasks.

### Try a source edit

Run the following once in a clean checkout. The CLI refuses to overwrite an existing output path.

```sh
just cli patch examples/service.svg examples/change.json patched.svg --strict &&
  just cli convert patched.svg service.excalidraw &&
  just cli lint service.excalidraw --strict
```

The [patch](examples/change.json) moves the API box in the [order diagram](examples/service.svg) 40 px to the right. The audit log stays 72 px below it. The database stays in place, its label changes to PostgreSQL, and a Redis box splits the original arrow.

### Mutation testing

```sh
just mutate
just mutate --include src/layout.ts
just mutate --since main
```

The first command runs the [configured modules](https://github.com/mizchi/excalictl/blob/main/mutator.config.ts). The next two narrow the run to layout or to changes since `main`. [Mutator](https://github.com/mizchi/mutator) uses tsrs to type-check mutations and loads them directly into the [unit tests](https://github.com/mizchi/excalictl/blob/main/vitest.mutation.ts). The score excludes CLI subprocesses and code that runs only inside Chromium.

Read `.mutator/report/index.html` or `.mutator/report/mutation.json`. A `Survived` mutation escaped detection. `NoCoverage` means tests never exercised that code. A `CompileError` excludes the mutation from the score.

## CI and review

[CI](https://github.com/mizchi/excalictl/blob/main/.github/workflows/ci.yml) runs on pull requests, pushes to `main`, and manual dispatch. It checks the build, CLI JSON output, TypeScript examples, and rendering. The [GUI tests](https://github.com/mizchi/excalictl/blob/main/test/diagram.integration.test.ts) exercise all four combinations of reading and saving Excalidraw JSON and SVG with an embedded scene. They cover renaming, dragging, connections, groups, stacking order, curves, pressure data, and synchronization.

The mutation job covers the PR diff and modules affected by changed tests. Pushes to `main` run the full configured set. Surviving mutations appear as warnings. Download `visual-examples`, `slide-examples`, `icon-examples`, or `mutation-report` from the workflow run for up to 14 days.

## Publishing to npm

Maintainers update the version in `package.json` and write a short guide in `.github/releases/v<version>.md` with an example and any migration steps. Run `just changelog` with [git-cliff](https://git-cliff.org) and a full checkout including tags. Review the generated [changelog](CHANGELOG.md) against the diff and check contributor credits before merging the release PR into `main`.

```sh
just check
just test
just visual
npm pack --dry-run --ignore-scripts
```

After CI passes, tag the tested commit with `v<version>` matching `package.json` and push that tag. [release.yml](https://github.com/mizchi/excalictl/blob/main/.github/workflows/release.yml) verifies the version, runs checks and tests, builds the archive, and checks the built CLI and gallery. Only the publish job uses OIDC. npm trusts this workflow in `mizchi/excalictl` to publish the tested archive.

The workflow checks the summary and changelog entry before publishing. After npm succeeds, a separate job creates the GitHub Release from those notes. Stable versions update `latest` and prereleases update `next`. Verify the expected tag with `npm view excalictl dist-tags --json`. Install the released version in a clean project and run the [quick start](README.md#quick-start).
