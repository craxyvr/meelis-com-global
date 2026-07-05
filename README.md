# Meelis.Com Global Render Project

This is the global version of the Meelis.Com HTML app.

## What is global

- Accounts
- Online users
- Editable files
- Kaevats Files 2-day timer
- News posts
- Security logs
- Game leaderboard

## Passwords

- The UI says the editor password is `Edvyn003`.
- The real server-side editor password is `edvyn004` by default.
- On Render, you can change it with the `EDITOR_PASSWORD` environment variable.

## Local test

```bash
npm install
npm start
```

Open http://localhost:3000

Without `DATABASE_URL`, it works but uses memory only. Data resets when the server restarts.

## Render deploy

Use a Web Service, not a Static Site.
Build command: `npm install`
Start command: `npm start`
Add a Render Postgres database and set `DATABASE_URL` to its internal connection string.

Free Render Postgres databases expire after 30 days. For permanent saves, upgrade the database or use a permanent external Postgres database.
