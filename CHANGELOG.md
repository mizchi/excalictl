# Changelog

Generated from the commit history by [git-cliff](https://git-cliff.org). See [Contributing](CONTRIBUTING.md#publishing-to-npm) to prepare a release.

## 0.1.5 (2026-12-20)

### Documentation

- Use English labels for the code review diagram in both READMEs

## 0.1.4 (2026-12-20)

### Documentation

- Split English and Japanese READMEs into user and contributor guides
- Explain how people and AI agents share an editable Excalidraw scene
- Show the local editor logo and preview in both READMEs

### Release

- Publish GitHub release notes from the changelog after npm succeeds
- Generate release notes after checking the source tree

## 0.1.2 (2026-12-20)

### Changed

- Bundle an excalictl agent skill and document local editing from npm
- Stop examples on failed writes and support npm 12 pack output in tests

## 0.1.1 (2026-12-20)

### Added

- Check rendered Excalidraw diagrams with Chromium and vlmkit
- Add editable slide diagrams and check label sizes at presentation scale
- Resolve named Lucide icons and technology logos in editable diagrams

### Changed

- Resolve local Excalidraw library references as independently editable groups
- Open validated scenes in Excalidraw from the CLI
- Preview and edit diagrams locally with validated SVG and Excalidraw downloads

### Documentation

- Introduce excalictl as a CLI for AI agents and show the Excalidraw editing loop

## 0.1.0 (2026-12-20)

### Changed

- Add excalictl CLI and Node.js library for SVG and Excalidraw editing
- Type excalictl in TypeScript and exercise diagram operations with Vite+ and Mutator
- Run Vite+ and Mutator in GitHub Actions
- Use Vite+’s bundled tsrs for type checks and Mutator
- Add a typed diagram DSL and round-trip GUI edits through Excalidraw
- Round-trip typed SVG shapes and editable curves through Excalidraw
- Add eight editable SVG examples and round-trip rotations, stroke patterns and compound lines
- Combine the eight editable diagrams into a Japanese pattern guide and preserve grouped labels
- Preserve grouped rectangle labels across Excalidraw and plain SVG edits
- Exercise SDK label ordering and arrow bindings with Mutator
- Align SVG group and PNG limits with reimport and test shape and path boundaries
- Add versioned CLI reports, bounded stdin and command validation for explainer

### Release

- Publish tested excalictl tarballs to npm with GitHub OIDC
