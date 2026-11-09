# Blockwarden — Minecraft SMP Discord control room

Blockwarden is a TypeScript monorepo containing a discord.js v14 bot, an Express/Mongoose API, and a Next.js dashboard.

## Requirements

- Node.js 22 or newer and npm
- MongoDB
- A Discord application and bot, invited to the target server
- For whitelist approvals: a Minecraft Java server with RCON enabled and reachable only from the backend host

## Local setup

1. Copy `backend/.env.example` to `backend/.env` and `dashboard/.env.example` to `dashboard/.env.local`.
2. Set `MONGODB_URI`, a random `SESSION_SECRET` of at least 24 characters, the Discord bot token/client ID/client secret, and the dashboard URL.
3. In the Discord Developer Portal, configure the OAuth redirect URI to `http://localhost:4000/auth/discord/callback`. Enable the **Server Members Intent** and **Message Content Intent** for the bot.
4. Invite the bot with `bot` and `applications.commands` scopes. Grant the permissions required by enabled features: View Channels, Send Messages, Read Message History, Manage Messages, Moderate Members, Kick Members, Ban Members, and Manage Channels.
5. Run `npm install`, then `npm run dev`. The dashboard is at `http://localhost:3000`; the API health check is at `http://localhost:4000/health`.
6. Sign in with an account that has **Manage Server** in the guild. Configure the bot's role position above members it must moderate.

Set `COMMAND_GUILD_ID` during development to register slash commands immediately in one guild. Leave it empty to register global commands (Discord may take time to propagate global command changes).

## Production deployment

Deploy `backend` as a persistent Node.js service and `dashboard` as a Next.js application. Configure the backend environment from `backend/.env.example`; configure `NEXT_PUBLIC_API_URL` to the public API origin in Vercel. Use HTTPS for both origins. When they are on different sites, set `COOKIE_DOMAIN` as appropriate; the backend uses secure, HTTP-only, cross-site cookies in production and restricts CORS and state-changing API requests to `FRONTEND_URL`.

The backend must remain online for gateway events, expiry scheduling, and Minecraft status updates. Configure MongoDB backups and alerts for `/health`. Keep `SESSION_SECRET`, Discord credentials, and RCON credentials private. Never expose RCON to the public internet.

## Features

- Moderation slash commands: `/mute`, `/ban`, `/unban`, `/kick`, `/softban`, `/warn`, and `/purge`. Infractions are persisted; temporary bans are automatically lifted. Discord timeouts expire natively.
- AutoMod: configurable regex blacklist, flood threshold, link filtering, allowed domains, and sensitivity normalization.
- Logs: configurable moderation and message channels; message create/edit/delete events include actor, channel, timestamp, and before/after content where available.
- Tickets: customizable panel, category picker, private ticket channels, staff claims, close/delete controls, and downloadable JSON/HTML transcripts.
- Welcome: per-guild welcome embeds with configurable channel, title, description, banner, and `{user}`, `{server}`, and `{memberCount}` placeholders.
- Auto-role: assign selected per-guild Discord roles to new members. The bot needs Manage Roles and its highest role must sit above each configured role.
- Minecraft: configurable live Java server status embed (using `minecraft-server-util`) edits one stored Discord message at a per-guild interval; `/whitelist` applications are also supported. Approving an application runs `whitelist add` through RCON.
- Dashboard: Discord OAuth, guild filtering by Manage Server permission, per-guild feature switches and settings, Discord channel/role selectors, live ticket-panel preview, infractions, and whitelist review.

## Data and operational notes

- MongoDB persists guild configuration, sessions, moderation infractions, tickets, and whitelist requests.
- `MINECRAFT_HOST` and `MINECRAFT_PORT` in the backend environment prefill a guild's Minecraft settings the first time its configuration is loaded. Select a status channel in the dashboard to publish the monitor; per-guild dashboard settings can override the address.
- The bot caches guild configuration for up to five seconds; dashboard updates invalidate that cache.
- Discord and database errors are logged and surfaced as API/interaction errors rather than silently treated as success.
- Discord's bulk-delete API does not remove messages older than 14 days; `/purge` skips them.
- Message content logging and the Message Content privileged intent should be disclosed to your community and configured to comply with your local privacy requirements.

## Commands

At the repository root:

- `npm run dev` — start API/bot and dashboard
- `npm run build` — build both workspaces
- `npm run typecheck` — type-check both workspaces
