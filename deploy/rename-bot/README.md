# The rename bot on Railway

One service, one replica, no build step. The container copies the interpreter and the libraries and runs
`examples/rename_bot.moss`; nothing is compiled at start-up, so a restart costs a container start and a
`node` process, nothing more.

## What it needs

| Setting | Value | Why |
| --- | --- | --- |
| `TELEGRAM_BOT_TOKEN` | the bot token | the only secret; set it as a service variable, never in the repository |
| `RENAME_BOT_ROUNDS` | `1000000` | keeps the poll loop running; the default is the same, it is here so it is visible |
| `RENAME_BOT_JOBS` | `/data/jobs` | where the journals and conversations live; point it at a volume if you want them to survive a redeploy |

The image is `node:22-slim` with four directories copied in. Measured locally, the bot idles at about 60 MB
resident and does one `getUpdates` call every 20 seconds while it is idle - long polling, so an idle minute is
three requests, not a hundred and twenty.

## Single instance

`numReplicas` is 1 and must stay 1. Two pollers on one token make Telegram answer `409 Conflict: terminated by
other getUpdates request`, and messages go unanswered. The bot also exits on a 409 rather than fighting for the
token, so a stray second copy fails loudly instead of stealing updates.

## Deploying

From the Railway dashboard: New service, Deploy from the GitHub repository `DeNelli-Go/moss`, set the root
directory to the repository root and the config file to `deploy/rename-bot/railway.json`. Set the two
variables above, then deploy. The service has no public networking: the bot polls Telegram, nothing connects
to it.
