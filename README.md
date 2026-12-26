# Lookback

A visual history of what your app looked like, read from GitHub.

GitHub shows how code changed. Lookback shows what people saw: one picture per version, what appeared, what went missing, and the moment it happened. It is meant for people who direct their app and leave the code to an agent.

![Lookback showing a sample booking site. The newest version added prices and lost its “Book court 3” button, which is circled.](docs/lookback.png)

The picture shows a sample site. Someone asked for prices, and the button to book a court went missing in the same change.

This is an early prototype. It only reads, unless you start it with `--restore`.

## Try it

You need Node.js 24 or newer, Git, the [GitHub CLI](https://cli.github.com) signed in, and Microsoft Edge or Google Chrome. So far it has only been tested on Windows.

```
git clone https://github.com/meruw/lookback.git
cd lookback
npm install
node src/main.ts <owner>/<repo>
```

Then open http://localhost:4173.

Most apps made with React, Next.js, Vite or similar tools have to be built before they can be seen. That runs the project's own code on your computer, so you have to ask for it:

```
node src/main.ts <owner>/<repo> --build
```

| Option | Meaning | Default |
| --- | --- | --- |
| `--build` | Build the versions that need it. Only for repositories you trust | off |
| `--restore` | Allow going back to a version. Needs write access to the repository | off |
| `--app` | Folder of the web app, such as `apps/web` | found automatically |
| `--env` | A file with the public settings the app needs, used as `.env.local` while building | none |
| `--jobs` | How many versions to prepare at the same time | up to 4 |
| `--page` | Page to follow, such as `about/` | the home page |
| `--max` | How many commits to go back (up to 1000) | `100` |
| `--port` | Port of the local app | `4173` |
| `--once` | Print the history and exit | off |

Lookback keeps a copy of the repository and its pictures in a `lookback` folder inside the temporary folder of your system. Set `LOOKBACK_CACHE` to use another place, or delete it to start over.

## How it works

1. **Read.** The GitHub REST API gives the commits, the Pages settings and the deployment that is live.
2. **Find.** Each version is looked for in three places: ready in the repository, published by a service such as Vercel or Netlify (GitHub keeps the address of each deployment), and, with `--build`, built here. Versions that look the same are not built twice.
3. **Look.** An installed browser takes a picture of each version. It is always noon on the day of the commit and chance is fixed, so an app that greets the evening or moves on its own does not look like a new version.
4. **Compare.** The visible things on each page (buttons, fields, titles, links, pictures, text) are matched with those of the version before. Commits that nobody would notice are folded away.

The comparison follows fixed rules. No AI model is involved, so the same history always gives the same answer.

## Going back

With `--restore`, every earlier version has a "Go back to this version" button. After you confirm, Lookback adds one commit to the default branch that brings back the files of that version.

- History only grows. Lookback never forces a branch, and GitHub refuses the change if it would drop a commit.
- If anyone changed the project since you opened it, nothing happens and Lookback tells you.
- Undo adds another commit that brings the newer files back.
- All files of the repository go back, not only the visible app. Saved data does not. Lookback warns you when the database setup is different.
- Protected branches are left alone.

## Limits

- Published copies often cannot be used: many ask for a sign-in and older ones get deleted. Those versions need a build.
- Builds get no tokens or settings from this computer and install scripts are off, but they are not isolated from it. Do not build code you do not trust.
- A build is stopped after three minutes. Versions that did not build are remembered and not tried again.
- Only the main line of the default branch is followed. Work on other branches appears when it is merged.
- Content that an app picks at random can differ between versions even though chance is fixed.
- Only the visible part of an app is run, not its server. An app that depends on one shows an empty list, an error or a sign-in page, and its history says little. Lookback marks those versions.
- Versions of apps that need a server of their own, such as many Next.js apps, have a picture but cannot be opened later.
- One page and one window size at a time, and only what is there when the page has settled. Intros and animations are not followed.
- Old versions may load fonts, scripts and images from the web, but background requests to other sites are blocked while pictures are taken. "Open version" runs the old page normally in your browser, without that block.
- Only run it on repositories you trust, since it opens their pages in a browser.

## Develop

```
npm test
npm run check
```

The tests build a small website with a known history and check what Lookback says about it.

## License

[MIT](LICENSE)
