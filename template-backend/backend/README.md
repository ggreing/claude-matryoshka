# The app's server

This server is for trying the app on your own computer. `npm run dev` starts it beside the
screens and sends every `/api` request to it. Its data is one SQLite file, `.data/app.db`;
delete that folder to start again from `seed.ts`.

**Do not put it on the internet as it is.** It was made for trying things out:

- the login, if there is one, is pretend: anyone can say they are anyone;
- nothing limits who may read or change what;
- payment, email, text messages and other outside services are stand-ins that do nothing;
- the data is thrown away whenever `schema.sql` changes.

Needs Node 22.13 or later.
