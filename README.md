# Care Log

The care app for Lisina's aides, Keighly, Josh and Casey: schedule, hours and expenses, chat, notes, notifications.

- `src/functions/api/[[path]].js` is the server (accounts, schedule, chat, push notifications, email).
- `src/public/` is the app people use on their phones.
- `worker.js` is the built Worker that Cloudflare runs: the server plus the app files bundled into one file.
- `wrangler.toml` connects it to the `care-log` D1 database, Workers AI (translation) and the Sunday-evening summary.

Every push to `main` deploys automatically through Cloudflare Workers Builds.

Email sending needs a `RESEND_API_KEY` secret set in the Cloudflare dashboard (never in this repo).
