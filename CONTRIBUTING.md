# Contributing to Matryoshka

Bug reports, fixes, translations and ideas are all welcome. This page says how to report a problem, how to set the project up, and what a change needs before it can be merged.

Issues and pull requests can be written in English or Korean. A question is welcome as an issue too.

## Reporting a bug

[Open an issue](https://github.com/ggreing/claude-matryoshka/issues/new/choose) with the bug form. [Known limits](docs/REFERENCE.md#known-limits) lists what is already known not to work.

What helps most:

- what you asked for, what you did and what you saw;
- the versions: the plugin's (`claude plugin list`), Claude Code's (`claude --version`) and Node's (`node --version`);
- your operating system, and the browser the workspace opened in;
- a picture or a short recording, when the problem is something on the screen;
- the record of the run, from the `.matryoshka/` folder of your project: `activity.jsonl` says who did what and when. If you can make it happen again, start Claude Code with `MATRYOSHKA_TRACE=1` set and add `trace.jsonl`, which has every call the server was asked.

These files hold your request, your memos and the names of your project's files. Read them before you attach them, and cut what you would not make public.

## Suggesting a change

For anything bigger than a fix (a new feature, a change to a rule such as who gets which work, a new package), open an issue first and say what you are trying to do. It saves you writing code for a direction that is then not taken.

Good places to start:

- the issues labelled [good first issue](https://github.com/ggreing/claude-matryoshka/issues?q=is%3Aissue%20state%3Aopen%20label%3A%22good%20first%20issue%22), each of which says what is asked and when it is done;
- the [known limits](docs/REFERENCE.md#known-limits), each of which says what does not work yet;
- the Japanese and Chinese of the workspace and of the READMEs, where corrections from people who speak them are especially welcome;
- trying the plugin on your own system and saying what happened: every measured run so far was on Linux.

## Setting up

You need Node.js 22 or 24, with npm. The plugin itself runs on Node 20.19, but the server it gives an app with an API needs 22.13, and so do the tests of that server. The project is developed on Node 22, and the checks pass on 24 as well.

```bash
git clone https://github.com/ggreing/claude-matryoshka
cd claude-matryoshka
npm install
npm run check   # type-check, bundle, tests
```

On a fresh clone every test passes but the ones that open the workspace in a real browser (`ui.test.ts` and `preview-ui.test.ts`), which are skipped. To run those too:

```bash
npm i --no-save playwright && npx playwright install chromium
```

`npm run check` then runs every test. The first run needs the network, because some tests install the app template with the real npm.

To use your checkout in place of the installed plugin:

```bash
claude --plugin-dir /path/to/claude-matryoshka
```

Then start a project in an empty folder, as the [README](README.md#quick-start) shows. A live session uses your own Claude Code plan. Most changes do not need one: the tests drive the server with scripted agents in place of the models.

To see in a few seconds that the plugin still starts, on the Node you have:

```bash
npm run smoke
```

It goes once through what a session does, with the parts as they are installed: the built server, the workspace, an app from the template, the hooks, and a memo that wakes the Worker. Like the tests, it installs the app template with the real npm. It runs the bundle as it is, so build first if you changed the server.

To see the workspace without Claude Code, keep the pictures the browser tests take of each state (this needs the browser above):

```bash
MX_SHOTS=shots npx vitest run server/test/ui.test.ts server/test/preview-ui.test.ts
```

## Where things are

| To change | Look in |
|---|---|
| A rule: who gets which work, who owns a file, what happens to a memo | `server/src/store.ts` |
| What the models can call, and what the browser can ask | `server/src/tools.ts`, `server/src/http.ts` |
| The workspace, the page in the browser | `server/ui/` |
| The app shown in the workspace | `server/src/preview.ts`, `server/preview/runner.mjs` |
| What the Worker and the agents are told | `skills/`, `agents/` |
| What Claude Code reports to the server, and what it is refused | `hooks/` |
| The app every project starts from | `template/`, `template-backend/`, `template-3d/`, `template-story/`, `template-game/` |
| The words on the screen | `server/ui/strings.js`, `server/ui/said.js` |
| The benchmark | `bench/` (its own tests: `npm run bench:test`) |

Every file, rule, setting and test is in [docs/REFERENCE.md](docs/REFERENCE.md). The design, and the log of every live session, are in [docs/PLANNING.md](docs/PLANNING.md), in Korean.

## What a change needs

- **A test.** A fix comes with a test that fails without it, and a new rule with tests of the rule. The tests are in `server/test/`, one file for each part.
- **The bundle, built again.** The plugin runs `server/dist/index.mjs`, which is committed so that the plugin works without `npm install`. After changing anything under `server/src/`, run `npm run build` (`npm run check` does it too) and commit the bundle with your change. Some tests run the bundle and not the source, so build before you run `npx vitest` on its own. The check on your pull request builds it again, and fails if what you committed is not what your source builds.
- **Nothing newer than Node 20.19 in what runs on the user's computer.** The server, the hooks (`hooks/`) and the preview runner (`server/preview/runner.mjs`) run on the user's Node, which may be 20.19. The type-check stops a JavaScript built-in that came later (`Map.groupBy`) in the server's source. It does not stop a later function of Node's own modules, and it does not read the packages inside the bundle, or the hooks and the runner, which are plain files. For those, the check on your pull request starts the plugin on Node 20.19.0 (`npm run smoke`), and notices only what that one start runs. The server an app gets (`template-backend/`) is the exception: it needs 22.13.
- **A reason for any new package.** Installing the plugin installs nothing else: what the server needs is inside the bundle, and the hooks and the workspace are plain files. A package the server needs goes in `devDependencies` and into the bundle, and the pull request says why it is needed. The hooks and the workspace take none.
- **What the README says of privacy, kept.** The plugin asks for, reads and stores no credentials, makes no model calls of its own, and its hooks talk only to its own server on 127.0.0.1. A change keeps to that, and adds no reporting of what a user does.
- **No build step in the workspace.** `server/ui/` is plain JavaScript modules and one stylesheet, served as they are. The page may load only its own files (`Content-Security-Policy: default-src 'self'`): no inline script or style, and nothing from another site.
- **The look of the workspace.** It follows [docs/DESIGN.md](docs/DESIGN.md) (Korean). In short: dark neutral colours divided by thin lines. Colour means two things only, an agent's colour for "at work now" and orange for "yours". Corners are square. No cards, pills, gradients, decorative icons or emoji, no percentages of progress, and nothing drawn that did not happen.
- **Every word on the screen in four languages.** The words are keyed by the Korean they were first written in (`server/ui/i18n.js` explains how), and `server/ui/strings.js` has the English, Japanese and Chinese of each. A test fails when a word has no row, or a row has lost a `{blank}`. If you do not write Korean, use your English as the key and say so in the pull request, and say which of the languages you are not sure of. A sentence the server writes for a person is written in English there and listed in `server/ui/said.js`.
- **Exact versions in the app templates.** To move one, change the template's `package.json` and lockfile together and run the whole check: it installs the template and serves it for real.
- **A live session for what the models are told.** A change to `skills/` or `agents/` changes what the models do, and no test here shows whether it is for the better. Say in the pull request what you ran and what happened, or that you could not run one.
- **Real numbers and recordings.** Everything in the README is recorded from real sessions, and every number in it comes from a session's record or a measurement. A change to the README says where its numbers come from.

Line endings are LF everywhere, on Windows too; `.gitattributes` keeps them so.

## Pull requests

- Branch from `main`, and keep one change to a pull request.
- Run `npm run check` before you send it. GitHub then runs the same on the pull request ([check.yml](.github/workflows/check.yml)): on Node 22 with the tests that need a browser, and on Node 24 without. A third job starts the plugin on Node 20.19.0, the oldest it allows, where the tests themselves cannot run (`npm run smoke`). The run fails too when the check leaves a file changed, which is what a bundle that was not built again, or a lockfile out of step with `package.json`, looks like. On a first pull request to this repository, GitHub waits for the maintainer to approve the run.
- When a user of the plugin would notice the change, add a line to `CHANGELOG.md` under `## Unreleased`. Add that heading above the newest version if it is not there.
- `README.md` is the source of the other three READMEs. If you change it, change them where you can, and say which you left.
- Leave the version numbers and `.claude-plugin/marketplace.json` as they are. Versions are published by the maintainer ([Releasing a version](docs/REFERENCE.md#releasing-a-version)).
- Write the first line of a commit as what is now true, with the part first where it helps: `Preview: have the icons ready at the start`, or `A file saved wrong and right again within 50 ms no longer stays failed`.

## License

Matryoshka is MIT-licensed ([LICENSE](LICENSE)), and what you contribute is taken under the same terms, so add only what you have the right to give under them. For code, fonts or pictures from elsewhere, say where they come from and under which terms, as the end of the [README](README.md#license) does.
