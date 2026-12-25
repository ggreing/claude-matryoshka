## What this changes

<!-- What is different after this change, and why. If there is an issue, link it: "Closes #12". -->

## How it was checked

<!--
What you ran and what it printed: the last lines of "npm run check" are enough.
(Where no browser is installed for the tests, the ones that need it are skipped.)
For a change to the workspace: a picture of it before and after.
For a change to skills/ or agents/: the live session you ran, and what happened.
-->

## Checklist

- [ ] `npm run check` passes
- [ ] A fix comes with a test that fails without it
- [ ] `server/dist/index.mjs` is built again and committed, if anything under `server/src/` changed
- [ ] `CHANGELOG.md` has a line under `## Unreleased`, if a user of the plugin would notice the change
- [ ] New words on the screen are in `server/ui/strings.js` in English, Japanese and Chinese

<!-- CONTRIBUTING.md has the reasons for each of these. Cross out what does not apply. -->
