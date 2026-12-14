# LunarEclips Discord Management

LunarEclips is a Discord bot and web dashboard for managing a clan/community server. The project is a TypeScript monorepo with a discord.js bot, an Express API, MongoDB persistence, and a Next.js dashboard.

## Features

- Prefix-only commands using `!`, including moderation actions and an interactive `!help` menu.
- Moderation: timeout, ban/unban, kick, softban, warning, purge, infractions, and expiry handling.
- AutoMod: configurable blocked patterns, flood limits, link filtering, and allowed domains.
- Tickets: dashboard-configured panels, private ticket channels, staff claims, close/delete controls, and transcripts.
- Welcome messages and automatic role assignment for new members.
- Moderation and message audit logs.
- Security: opt-in audit alerts, owner/operator allowlists, unauthorized Administrator-role grant rollback, @everyone blocking, and role/channel delete recovery. Recovery is only attempted when Discord identifies the actor.
- Recruitment: per-server recruit records, staff permissions, audit logs, leaderboards, CSV exports, and role milestones.
- DM campaigns: saved templates, role-targeted delivery, IST/timezone scheduling, cancellation, delivery reports, and recorded-message cleanup. Campaigns are limited to 3 per server per day and 100 recipients each.
- Team operations: reusable warp templates and join links, voice attendance reports, active checks with an optional non-responder role purge, ordered promotion/demotion ladders, team operator allowlists, war priority, private war rooms, and PD role/channel settings.
- Optional Minecraft status and whitelist-request modules retained from the original project.
- Dashboard sign-in with Discord OAuth; server settings are restricted to users with Manage Server.
- Live bot/API health indicator and dashboard controls for channels, roles, and module settings.

## Requirements

- Node.js 22 or newer and npm.
- MongoDB (local or MongoDB Atlas).
- A Discord application and bot invited to your server.

## Local setup

1. Copy `backend/.env.example` to `backend/.env` and `dashboard/.env.example` to `dashboard/.env.local`.
2. Set `MONGODB_URI`, a random `SESSION_SECRET` of at least 24 characters, `DISCORD_BOT_TOKEN`, `DISCORD_CLIENT_ID`, and `DISCORD_CLIENT_SECRET`.
3. In the Discord Developer Portal, set the OAuth redirect URL to `http://localhost:4000/auth/discord/callback`. Enable the **Server Members Intent** and **Message Content Intent**.
4. Invite the bot with the `bot` scope. Grant the permissions required by enabled features: View Channels, Send Messages, Read Message History, Manage Messages, Moderate Members, Kick Members, Ban Members, Manage Roles, and Manage Channels.
5. Run `npm install` and `npm run dev`. The dashboard runs at `http://localhost:3000`; the API health check is at `http://localhost:4000/health`.
6. Sign in with an account that has **Manage Server** in the guild. Place the bot's highest role above roles it needs to assign and members it needs to moderate.

Commands are message-prefix commands only; for example, use `!help`, `!ban @member reason`, `!recruit @member`, and `!ticket-panel`. Starting the backend removes previously registered global slash commands (and guild commands for `COMMAND_GUILD_ID`, if configured). `!help` contains category pages for security, recruitment, broadcasts, and team operations.

Security recovery requires the bot to have **View Audit Log**, **Manage Roles**, and **Manage Channels**. The server owner is trusted automatically; add other trusted staff to the security whitelist. Unattributed deletions are logged but not restored. Ban/kick/webhook/guild shields are audit alerts only; the bot does not automatically ban operators or remove their permissions.

Recruitment and team commands require Manage Server or configured recruiter/operator access. Assign the bot a role above roles that it must manage. Role broadcasts require Manage Server, never target @everyone, send at most 100 current role members per campaign with a delay, and retain delivery IDs so cleanup only removes DMs sent by this bot. Give the bot the privileged **Server Members Intent** for member lookup and role-targeted campaigns.

`!dmschedule @role 2026-12-20 18:30 template-name` interprets local time in the configured broadcast timezone (default `Asia/Kolkata`). ISO timestamps with an explicit offset are also accepted. Prefix commands are not application commands and therefore require the **Message Content Intent**.

## Hosting

The bot gateway must stay online continuously, so host the backend as a persistent Node.js web service (for example, Render) and the dashboard as a separate Next.js web service (for example, Vercel). Use MongoDB Atlas or another reachable MongoDB host.

### Backend service

- Root directory: repository root.
- Build command: `npm install && npm run build --workspace backend`
- Start command: `npm run start --workspace backend`
- Set all backend values from `backend/.env.example` in the hosting provider's secret environment settings.
- Set `FRONTEND_URL` to the public dashboard origin and `DISCORD_REDIRECT_URI` to `https://<backend-host>/auth/discord/callback`.
- Configure the exact same OAuth callback URL in the Discord Developer Portal.
- Keep the service persistent; it runs the Discord gateway, API, and scheduled moderation expiry work together.
- Discord gateway startup failures are logged with attempt IDs and retried with backoff; rate-limit retry delays are honored.

### Dashboard service

- Deploy the `dashboard` workspace as a Next.js application.
- Set `NEXT_PUBLIC_API_URL` to the public backend origin (no trailing slash).
- Set the backend `FRONTEND_URL` to this dashboard's public origin.
- Use HTTPS for both services so the dashboard's Discord session cookie works across origins.

Configure CORS and OAuth using the final deployment URLs before going live. Never commit `.env` files, bot tokens, client secrets, or MongoDB credentials. Use the provider's secret settings, enable MongoDB backups, and monitor the backend `/health` endpoint.

## Scripts

From the repository root:

- `npm run dev` — start the API/bot and dashboard.
- `npm run build` — build both workspaces.
- `npm run typecheck` — type-check both workspaces.
- `npm test` — run backend tests.

Message content logging and Discord's Message Content privileged intent should be disclosed to your community and configured to comply with local privacy requirements. Discord bulk deletion cannot remove messages older than 14 days.
