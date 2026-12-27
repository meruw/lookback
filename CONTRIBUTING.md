# Contributing

Ideas, problems and pull requests are welcome. For something large, open an issue first, so that nobody works for nothing.

## Setting up

You need Node.js 22.18 or newer, Git, the GitHub CLI (`gh auth login`), and Google Chrome or Microsoft Edge.

```sh
git clone https://github.com/meruw/lookback.git && cd lookback && npm install
node src/main.ts you/your-app              # Node.js runs the TypeScript as it is
npm run check                              # types, rules and format
npm run format                             # puts the format right
node --test test/checkup.test.ts           # one file of tests
npm test                                   # all of them, a few minutes
npm run engine                             # only if you change the engine. Needs Rust
```

After a change to the engine, the check called **Picture engine** offers the file that belongs into `src/engine.wasm`. That way everybody can see that it was made from this code.

The tests build small websites with a known history, take real pictures of them, and check what Lookback says. They never touch GitHub.

## What a change should keep to

- **It is for people who do not read code.** Every sentence in the app has to make sense to them. No jargon, and always what to do next.
- **Rather miss something than raise a false alarm.** Whoever cannot read the code cannot tell the two apart.
- **Show a real picture before anything changes**, and make it possible to take it back.
- **Ask GitHub for as little as possible**, and write only after a yes.
- **No new dependency** without a very good reason. There is one, Playwright.
- A fix comes with a test that fails without it.

The [tour of the code](docs/how-it-works.md#development) says what every file does.
