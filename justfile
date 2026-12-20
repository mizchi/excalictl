setup:
    pnpm install --frozen-lockfile
    pnpm exec playwright install chromium
    pnpm run build

test:
    pnpm test

visual: build
    pnpm run visual

check:
    pnpm run check

typecheck:
    pnpm run typecheck

cli *args:
    node src/cli.mjs {{args}}

build:
    pnpm run build

mutate *args:
    pnpm exec mutator {{args}}
