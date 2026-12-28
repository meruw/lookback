# Contributing

Bug reports, ideas and pull requests are welcome. For larger changes, please open an issue first so we can talk about it.

## Setup

You need Node.js 22.18 or newer, Git, the GitHub CLI (`gh auth login`), and Chrome or Edge.

```sh
git clone https://github.com/meruw/lookback.git && cd lookback && npm install
node src/main.ts you/your-app              # run it
npm run check                              # types, linting and formatting
npm run format                             # fix the formatting
node --test test/checkup.test.ts           # one test file
npm test                                   # all tests, takes a few minutes
npm run engine                             # only if you change the Rust code
```

If you change the engine, download the `engine.wasm` file from the **Picture engine** check of your pull request and commit it as `src/engine.wasm`. That way it's always built from the code in the repo.

The tests build small websites with a known history, take real screenshots of them and check the results. They don't use GitHub.

## Guidelines

- The app is for people who don't read code. Avoid jargon in the interface and tell people what they can do next.
- A missed problem is better than a false alarm, because users can't check the code themselves.
- Show a screenshot of the result before changing anything, and make sure it can be undone.
- Use as few GitHub API requests as possible, and only write after the user agrees.
- In the app, red, green and blue mean removed, added and changed. Everything else is neutral. Each screen has at most one filled button.
- Don't add dependencies without a good reason. There's currently one, Playwright.
- Bug fixes need a test that fails without the fix.
- The website is in [`site/`](site). Its guide is generated from [`docs/`](docs), so edit it there.

There's a [list of all source files](docs/how-it-works.md#development) with a short description.
