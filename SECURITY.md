# Security

Lookback runs on your computer, uses your GitHub session, and with `--build` it runs the code of the project you open. So a mistake here can matter.

**Please do not open a public issue for a security problem.** Report it in private: open the [Security tab](https://github.com/meruw/lookback/security) of this repository and choose **Report a vulnerability**. Say what you did, what happened, and which version it was (`npx github:meruw/lookback --version`).

Only the newest release gets fixes. What leaves your computer, and when, is written down in [how it works](docs/how-it-works.md#what-leaves-your-computer).

## What it promises

These are the promises that matter most. If one of them does not hold, that is a security problem:

- Without `--restore` or another option that says so, nothing is written to GitHub.
- It never forces a branch of yours and never deletes a commit.
- It never sees or stores your GitHub token. Requests go through the GitHub CLI.
- Other websites, old versions of an app, and other people who use the same computer cannot ask Lookback for anything.
- What `--record` writes down has no passwords, tokens or keys in it.
- While it takes pictures, an app can load styles, scripts, fonts and images from the web, and nothing else. What was recorded or written in a form goes to nobody who did not have it already.
- A secret key that it finds is never shown, stored or sent as a whole.

What is not promised: `--build` runs the code of the project on your computer. Use it only with projects you trust.
