# Security

Lookback runs on your computer with your GitHub session, and with `--build` it runs the code of the project you open.

Please don't open a public issue for a security problem. Go to the [Security tab](https://github.com/meruw/lookback/security) of this repo and choose **Report a vulnerability**. Include what you did, what happened and the version (`npx github:meruw/lookback --version`).

Only the latest release gets fixes. What Lookback sends and where is described in [How it works](docs/how-it-works.md#what-leaves-your-computer).

## What counts as a security problem

Anything that breaks one of these rules:

- Nothing is written to GitHub without `--restore` or another option that says so.
- Lookback never force-pushes to your branches and never deletes commits.
- It never stores your GitHub token. With the GitHub CLI it never sees it, and without it, it only keeps it in memory.
- Other websites, old versions of an app and other users of the same computer can't send requests to Lookback.
- Recordings made with `--record` don't contain passwords, tokens or keys.
- While taking screenshots, an app can only load styles, scripts, fonts and images. Recorded data and text typed into forms aren't sent to anyone new.
- Keys that Lookback finds are never shown, stored or sent in full.

`--build` running the project's code is expected. Only use it with projects you trust.
