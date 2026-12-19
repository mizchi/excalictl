setup:
    pnpm install --frozen-lockfile
    pnpm exec playwright install chromium

test:
    pnpm test

check:
    pnpm check

cli *args:
    node src/cli.mjs {{args}}
