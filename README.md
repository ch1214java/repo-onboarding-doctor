# Repo Onboarding Doctor

A small CLI that scans a repository for gaps that slow down new contributors.

It checks for:

- missing or invalid `package.json`
- missing test/dev/start scripts
- missing `engines.node` or current Node version mismatch
- missing or conflicting lockfiles
- README files without copy-pasteable install/run commands
- environment variables referenced in code but missing from `.env.example`
- missing GitHub Actions CI when a test script exists
- common `.gitignore` gaps

## Install

```bash
npm install -g repo-onboarding-doctor
```

Or run from source:

```bash
npm install
npm run build
node dist/cli.js .
```

## Usage

```bash
repo-doctor .
repo-doctor ../my-app --fail-on medium
repo-doctor . --format json
```

By default, the CLI exits with code `1` only for high severity findings. Use `--fail-on medium` to make CI stricter.

## GitHub Actions

```yaml
name: Repo onboarding doctor

on:
  pull_request:
  push:
    branches: [main]

jobs:
  onboarding:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm install -g repo-onboarding-doctor
      - run: repo-doctor . --fail-on medium
```

## Development

```bash
npm install
npm run check
```

## License

MIT
