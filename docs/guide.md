# What Lookback can do

Every part of Lookback, with a picture of it. To start, see the [README](../README.md#quick-start). To let GitHub do the work, see [Running by itself](automation.md).

- **See what happened:** [The life of a thing](#the-life-of-a-thing) · [Finding your way](#finding-your-way) · [Catching up](#catching-up) · [Screens behind clicks and forms](#screens-behind-clicks-and-forms) · [In the dark, and in other languages](#in-the-dark-and-in-other-languages) · [Apps with a server or a sign-in](#apps-with-a-server-or-a-sign-in)
- **Know how it is today:** [Online](#online) · [The map](#the-map) · [Check-up](#check-up) · [Style](#style) · [When somebody shares it](#when-somebody-shares-it) · [Safety](#safety)
- **Decide what comes next:** [Try-outs](#try-outs) · [What must stay](#what-must-stay) · [Going back](#going-back) · [Changing it yourself](#changing-it-yourself) · [When did it break?](#when-did-it-break) · [Wishes](#wishes) · [What’s new](#whats-new)

## The life of a thing

Click on anything in a picture. The panel tells its story, with a small picture of every turn: when it appeared, what it said, where it moved, when it looked different and when it was lost. The film strip shows in which versions it exists.

Things with a name, such as buttons and titles, are followed from version to version. Drawings have no name, so they are looked for by eye: the engine traces what is under the pointer and searches every picture for it. That happens inside the page, also on a shared one.

## Finding your way

![The history of an app. Somebody typed “cake” above the film strip. Three versions are lit, the text is circled on the picture, and a list says when it was there. Two versions have a yellow label with a star and a name.](find.webp)

**Find words in any version** looks through everything that ever stood on the pages you follow, and through the titles of the commits. Accents and capitals do not matter. The versions that had the words light up, and a click tells the whole life of a find. It works on a shared history too.

**Save this version** gives it a name of your own, such as “The one my client liked”. The names are kept on GitHub with the project, away from its tags and branches, so everybody who opens it with Lookback finds them, and no workflow takes them for a release. Removing a name leaves the version where it is.

## Catching up

![A page says “3 new versions since Nov 23”. Below it are two pictures, half the app of then and half the app of now, with what is gone, new and changed. Lists say what must stay and does not, what is not right since then, and how it got there.](catch-up.webp)

You were away, and your agents were not. **Catch up** puts the app you saw last next to the one of now. It tells what is different **in the end**: what came and went in between is only listed as the way there. It also says what broke since then, what was put right, whether something that [must stay](#what-must-stay) is gone, and which pull requests wait for you. Instead of your last visit, you can choose a week, a month or the first version.

GitHub can send you the same [once a week](automation.md#a-letter-every-week), by mail.

## Screens behind clicks and forms

Many screens have no address: people get there by clicking. Write down the way as you would say it:

```sh
npx github:meruw/lookback you/your-app --page "/ > Start the demo > Settings"
npx github:meruw/lookback you/your-app --page "/ > Your name: Ana > Size: Large > Next"
```

With a colon, Lookback writes in a field, chooses from a list or ticks a box. `Enter` presses that key. The way is part of the name of the screen, so never write a password there. For a sign-in, [show it once](#apps-with-a-server-or-a-sign-in). Lookback keeps back every request that would carry what was written, so a form only leads on when the app can do that by itself or when its answer was recorded.

A way that begins with a button starts on the home page, so `--page "Start the demo > Settings"` is the same as the first one.

Lookback clicks its way there in every version. It recognizes a button that was reworded, and skips a welcome message that no longer shows up. When the way is blocked, the history says which button is missing, also when it never was there. With `--record` you do not have to write anything: Lookback watches how you get there.

## In the dark, and in other languages

![The history of an app, seen on a device that is dark at night. The versions of November 30 and later are dark. Next to the picture it says that a line of text is hard to read there.](dark.webp)

You see your app by day and in your language. Others do not. With `--dark` and `--also es`, or the same settings on the start page, every page is followed in those ways too, as **Home (dark)** and **Home (Spanish)**.

- **In the dark** Lookback finds the words that disappear, which nobody notices by day.
- **In another language** it lists what is not translated, and the commit that forgot it. Names, addresses and single words are left out, because those are often the same.
- When a change is the same everywhere, it is told once.

Lookback asks as a browser does: it says that the device is dark, or which language it wants. An app that only switches with a button of its own needs [the way to that button](#screens-behind-clicks-and-forms). [Screens behind clicks](#screens-behind-clicks-and-forms) are followed in the dark, but not in other languages, because the words to click on are other ones there. Every way of looking takes as long as the first one, so a long history takes longer.

## Apps with a server or a sign-in

Many apps are an empty shell until their server answers, and old versions have no server. So you show the app once:

```sh
npx github:meruw/lookback you/your-app --record https://your-app.com
```

A browser window opens. Sign in if you need to, go to the page you want to follow, wait until it is complete, and close the window. Lookback writes down what the server answered and gives the same answers to every version, which also starts signed in. No server or database has to run. An address on your computer works too, such as `http://localhost:5173`.

The data stays on your computer. Before it is saved, Lookback takes out passwords, tokens, keys and cookies, wherever the server or the app wrote them, so the file does not open your account. What the pages show is in it, though, and in the pictures: record with made-up data if you want to share the history. `--forget` deletes it. With recorded data, a version may only ask the servers that were part of the recording.

A version that asks for something nobody recorded still shows a gap, and Lookback marks it.

## Online

![A page says that visitors are two versions behind. A box says that the last try to publish failed, at the step “Build”, with the reason and a button to try again. Below, a picture of the website, and a list of what is missing there.](online.webp)

What is on GitHub and what visitors get are not always the same. **Online** opens your website as a visitor would, without clicking on anything, and compares it with your newest version. It says which version people have, how many came after it, and what they are missing.

When publishing failed, you see at which step and why, without reading a log. **Try again** starts it once more, and **Ask for a fix** makes [a wish](#wishes) of it.

Lookback takes the address from the About box of the repository, or from GitHub Pages. If there is none, it asks you for one and remembers it on your computer. Which version is online it learns from the deployments on GitHub, or from the workflow that publishes your app. When your website shows data that the picture of your newest version cannot have, it says so instead of calling that a difference.

## The map

![Pictures of all screens of an app, joined by red lines: the home page on the left, and to its right the pages people reach from there. One of them is a dashed frame that says “This page does not exist”.](map.webp)

People who direct an app rarely know all of it. **Map** starts at the home page of today, follows every link, and draws what it finds. Click on a screen to see the whole page, how people get there, and what is wrong with it. **See its history** follows that screen from then on.

- A link that leads nowhere is a dashed frame, with the words people click on to get there.
- Pages of a finished website that Lookback found no link to are listed below it.
- Of pages that are alike, such as the posts of a blog, it opens three and counts the rest. It stops after 40.
- It follows links, not buttons. For a screen behind a button, [write down the way](#screens-behind-clicks-and-forms).

## Check-up

![A list of three things that are not right today. Each has a small picture with a red ring, a sentence such as “Link Prices leads to a page that does not exist”, the date and the commit where it began, and a button to ask for a fix.](check-up.webp)

An app can open and still be broken. For every version, Lookback looks for:

- pictures and files that do not load, and pictures so heavy that they take long on a phone
- links to pages, or to parts of a page, that do not exist
- words that are hard to read, and buttons cut off at the edge of the screen
- on phones, pages that are wider than the screen and buttons too small for a finger
- errors that the page reports, and buttons without a name for people who listen to the page
- buttons that do nothing, links that lead nowhere, and forms that nobody reads

It tells **since when**, also when the commit that broke something changed nothing you could see on the page.

Whether words can be read is measured in the picture, not in the styles. That works on photographs and drawings too, where tools that read styles have to give up, and down to the end of the page. Lookback only speaks up below a contrast of 2.5 to 1, or 1.8 to 1 for large letters. The recommendation of [WCAG](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), 4.5 and 3, is stricter, so this is no accessibility audit. It would rather miss something than raise a false alarm.

### Buttons that do nothing

![A list of four things that are not right today. A form that only loads the page again, a button “Get directions” that does nothing when people press it, and two links that lead nowhere. Each has a small picture with a red ring and the commit where it began.](nothing.webp)

An agent often draws a button before anybody decided what it does, and then nobody comes back to it. Lookback looks at who listens to every button, also in React, Vue, Svelte and others, and presses the ones where nobody does, or only code that is empty or writes to the console. If nothing happens then, nothing at all, it says so. What a button does may be invisible, such as copying a text or playing a sound, and that counts.

It never presses anything on your real website, and nothing leaves your computer while it tries. When it is not sure, it says nothing: for example when a part of the app did not load, or when one piece of code listens to the whole page and could mean any button. A button that does something, but the wrong thing, is for you to find: [this is how](#when-did-it-break).

### How heavy it is

![A large “1.4 MB”, and a bar for every version. The fourth one is red and says “+1.4 MB”. Below, a sentence names the picture that did it, and a list shows what weighs most.](weight.webp)

Apps get slow one commit at a time. At the end of the check-up, a bar for every version shows what people have to download before they see the first screen. The commits that made it much heavier are red, with the file that did it, also when nothing on the page changed. When a commit before it could not be shown, it says that too, because then nobody knows which of them it was. Text is counted packed, as websites send it. Versions that Lookback builds are somewhat heavier than the real ones, because their code is not made smaller. They are only compared with each other.

## Style

![A page says “4 pairs are almost the same”. Two greens next to each other can hardly be told apart, two texts have letters of 18 and 19 px, and two buttons have rounder and less round corners. Each has the date it came with and a button to ask for a fix.](style.webp)

When an app is made one request at a time, it collects a second green, a fifth size of letters and a button with rounder corners. Nobody decided that, and people feel it. **Style** lists every color, letter and button of the pages you follow, finds pairs that are almost the same, and names the commit the second one came with. **Ask for a fix** turns a pair into [a wish](#wishes) that says which one to keep.

Colors are compared [as eyes see them](https://bottosson.github.io/posts/oklab/), not by their numbers. Steps of gray are often meant, so those have to be much closer before Lookback says anything, and a color that only comes about because something shines through is never blamed. Colors inside of pictures do not count.

## When somebody shares it

![Four small pictures of the same app: in the tab of a browser, on Google, in a chat and on the screen of a phone. It is called “Vite App” everywhere. Below, a list says that this is the name of a tool, that the app does not say what it is, and that a link to it shows no picture. Each has a button to put it right.](shared.webp)

People meet your app before they open it: in a tab, on Google, in a chat, on the screen of a phone. Tools write their own name there, and nobody looks at it again. **When shared** shows all four, says what is not right, since when, and what the app was called before.

- **Names that a tool wrote**, such as “Vite App” or “Create Next App”, and icons that belong to a tool.
- **Pictures that chats cannot find**, because the address is not a full one, leads to somebody's own computer, or to nothing. WhatsApp also [leaves out](https://developers.facebook.com/documentation/business-messaging/whatsapp/link-previews/) those of more than 600 KB.
- **What only a script writes.** Chats read the page as it is sent and do not run it, so they may show another name than you see.

With `--restore` you put it right there: write the name and the description, or let Lookback make a picture of your app for chats. It changes the page of your app and shows you the result first. Apps that put their pages together from code, as Next.js does, can get another name this way, but no new description or picture. For those, **Ask for a fix**.

## Safety

![A page says “Everybody can read 1 secret”. Below it is an OpenAI key, of which only the beginning and the end can be seen, with what somebody could do with it, the commit it came with, and what to do in three steps. A list follows with parts of the app that have known holes.](safety.webp)

A secret key in an app is like a key under the door mat: whoever looks finds it, and you pay the bill. **Safety** reads what your website sends to its visitors, the code of today on every branch, and everything that was ever in its history, where a key stays after somebody took it out. It says who can read it, what they could do with it, since when, and what to do now, in the right order.

- It knows the keys of Anthropic, OpenAI, OpenRouter, Gemini, Groq, Hugging Face, Replicate, Stripe, GitHub, Amazon, Slack, SendGrid, Resend, Telegram and Supabase, private keys, addresses of databases with a password, and files with settings such as `.env`. Keys that are meant to be public are left out, and so are examples. This is no promise that nothing else is there.
- **A key never leaves your computer.** You see its first and last letters, and what you copy for your agent has only those. Lookback writes no issue about it, because in a public project that would show everybody where to look.
- **Parts with known holes** are the [Dependabot alerts](https://docs.github.com/en/code-security/dependabot/dependabot-alerts/about-dependabot-alerts) of GitHub in plain words. Each part is told once, with the version that puts all of it right. When Dependabot has a pull request for it, you can see [your app with the fix](#try-outs) before you keep it.

## Try-outs

When agents write the code, trying three ideas costs little. Ask yours for each idea on its own branch, open **Try-outs**, and choose by looking.

Every picture shows your app **of today** with that branch in it, not the branch as it was when it started. Drag over a picture to compare it with the app of now. **Open it** starts it in your browser.

**Keep this one** adds it to the default branch with a merge commit. The files are exactly those of the picture. If the branch has a pull request, GitHub marks it as merged. You can take it back with one click.

- It needs Git 2.38 or newer, and so does taking out a single change.
- When a branch and the newest version changed the same places, Lookback shows the branch by itself and says which files clash. It does not guess.
- A try-out that you kept and took back does not return to the list, because its branch is part of the history by then. To have it again, go back to the version where you kept it.
- Pull requests from other people's copies are counted, but not shown, because building them would run a stranger's code on your computer.

## What must stay

![Two things that must stay. The link “Prices” is red: it is gone since December 14, with the name of the commit that took it away. The button “Book” was there in every version, and says “Book a court” now.](must-stay.webp)

Agents tidy up, and sometimes a button that people need goes with it. Click on the thing in the history, choose **This must stay**, and say how much you mean it:

- It has to be **there**. It may move and be reworded, as long as it is still the same thing. New words are always mentioned, so that you can judge yourself.
- It has to be seen **without scrolling**, with nothing in front of it.
- It has to say **exactly these words**.

If the thing is there on a computer and on a phone, it has to stay on both. Lookback looks for it in every version, and the check-up says which commit lost it. A try-out that would lose it says so before you keep it. With [the workflow for pull requests](automation.md#pictures-on-every-pull-request), GitHub shows a green or a red sign called **Lookback: what must stay** next to each one.

To make it a rule, open **Settings → Rules** on GitHub, add a rule for your main branch, and require that sign. Then nobody can merge a pull request that breaks it. Every pull request into your main branch gets the sign, except those from other people's copies of the project, because their runs may not write. When something could not be checked, for example because the workflow does not follow its page, the sign says so. What must stay is kept on GitHub with the project, away from the code, so an agent cannot change it by the way.

## Going back

With `--restore`, every earlier version has a **Go back to this version** button. After you confirm, Lookback adds one commit to the default branch with the files of that version.

**Undo only this change** is for the times when something broke and good work came after it. Lookback merges the files without that one change, takes a real picture of the result, and shows it next to the app of now. Only then it asks. If later changes built on it, Lookback names the files and does nothing.

- **History only grows.** Lookback never forces your branches, so GitHub refuses any change that would drop a commit. The only one it replaces is its own, `lookback`, with [the picture for the README](automation.md#a-picture-for-your-readme).
- **Other people's work is safe.** If the project changed since you opened it, nothing happens and Lookback tells you.
- **Undo is one click.** It adds another commit that brings the newer files back.
- **Files go back, data does not.** All files of the repository return, not only the visible ones. If the database setup is different in that version, Lookback warns you first.

## Changing it yourself

![A dialog asks: Change “Your court, five minutes away” to “Your court, just around the corner”? Two pictures show the app now and afterwards, and a line below says which title changes.](by-hand.webp)

For another word or another photograph you need no agent. With `--restore`, click on it in the newest version and choose **Change the words** or **Change the picture**. Lookback finds the place in the code, changes only that, and takes a real picture of the result. When you like it, it becomes a commit, and **Undo** takes it back.

- **It checks itself.** The same words may be written in several places. Lookback tries them one after the other, until the thing you clicked on says what you wrote. If it never does, nothing changes. You can also change all of them at once. When the code uses the same words to decide something, Lookback says so, because then more than a word may change.
- **Only the words you changed are touched**, so what is bold or a link stays that way. What you write cannot become code.
- **A picture gets the place of the old one**, in the same file. Photographs are made smaller first, because one from a phone would make the page slow.
- Words that the app puts together, or gets from a server, are not in the code like that. Lookback says so, and you can [ask for the change](#wishes) instead.

An app that has to be built is built once for every place that is tried, so there it takes longer.

## When did it break?

![An app of November 21 runs inside of Lookback. Next to it are four answers: It works, It is broken, It was not there yet, I cannot tell. A bar below shows how many versions are left.](broke.webp)

Some things break without looking different: a button that saves nothing, a price that is wrong. Lookback cannot know what is right, but you can. In the check-up, choose **Find when it broke**, and say what does not work. Your app opens as it was in the middle of its history. Try it, answer, and half of the versions are ruled out. A hundred commits take seven answers. Then you know which change did it, and can undo only that one or ask for a fix.

Every commit that changed the app is in the search, also those that no picture shows. This is what programmers do with [`git bisect`](https://git-scm.com/docs/git-bisect).

## Wishes

![A dialog with a picture of the app, where the button “Book” has a red ring around it. Next to it somebody wrote: Make this button much bigger. My mother did not find it.](wish.webp)

Choose **Ask for a change**, click on what you mean, and say what should be different. You can send it two ways:

- **Save on GitHub** writes an issue with your words, the picture with a ring around the thing, and what helps to find it in the code. When a commit closes the issue, **Wishes** shows it before and after. If it is not right yet, one click opens it again.
- **Copy for my agent** copies the same as text, with the path of the picture, to paste into a chat with an agent on your computer. Lookback sends nothing.

The pictures live in the repository under `refs/lookback/pictures`, away from its branches. They start no workflow, are not downloaded with the code, and only people who can see the repository can see them. In a public repository, that is everybody.

## What’s new

![A list of three changes since the release v1.3.0. Each has a picture of the place that changed, a field with a sentence somebody wrote about it, and a check box. Next to it are a title, the name v1.4.0 and a button that says “Save as a draft”.](whats-new.webp)

The people who use your app do not read commits. **What’s new** lists what they could see since the last release, with a picture of each change. Choose what to tell, say it in your own words, and save it as a **draft** of a release on GitHub. Nobody sees a draft until you read it there and publish it.

What was undone later is left out at first. Releases also show up on the film strip, so you can see what people had with each of them.
