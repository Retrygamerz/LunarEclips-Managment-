import { randomBytes } from "node:crypto";
import { Router, type Request } from "express";
import { env } from "../config.js";

const router = Router();
const apiRouter = Router();
const DISCORD_API = "https://discord.com/api/v10";
const MANAGE_GUILD = 0x20n;

type DiscordUser = { id: string; username: string; global_name: string | null; avatar: string | null };
type DiscordGuild = { id: string; name: string; icon: string | null; permissions: string };
type DiscordToken = { access_token: string; refresh_token: string; token_type: string; expires_in: number };
type GuildRefreshResult = {
  guilds: NonNullable<Request["session"]["managedGuilds"]>;
  checkedAt: number;
  accessToken: string;
  refreshToken: string;
  tokenExpiresAt: number;
};
const guildRefreshTasks = new Map<string, Promise<GuildRefreshResult | null>>();

async function refreshAccessToken(req: Request, force = false) {
  if (!force && req.session.discordAccessToken && (req.session.discordTokenExpiresAt ?? 0) > Date.now() + 60_000) {
    return req.session.discordAccessToken;
  }
  if (!req.session.discordRefreshToken) return null;
  const response = await fetch(`${DISCORD_API}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.DISCORD_CLIENT_ID,
      client_secret: env.DISCORD_CLIENT_SECRET,
      grant_type: "refresh_token",
      refresh_token: req.session.discordRefreshToken
    })
  });
  if (response.status === 400 || response.status === 401) return null;
  if (!response.ok) throw new Error(`Discord token refresh failed (${response.status}).`);
  const token = await response.json() as DiscordToken;
  req.session.discordAccessToken = token.access_token;
  req.session.discordRefreshToken = token.refresh_token;
  req.session.discordTokenExpiresAt = Date.now() + token.expires_in * 1000;
  await new Promise<void>((resolve, reject) => req.session.save((error) => error ? reject(error) : resolve()));
  return token.access_token;
}

async function loadManagedGuilds(req: Request): Promise<GuildRefreshResult | null> {
  if (!req.session.discordUser) return null;
  let accessToken = await refreshAccessToken(req);
  if (!accessToken) return null;
  let response = await fetch(`${DISCORD_API}/users/@me/guilds`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (response.status === 401) {
    accessToken = await refreshAccessToken(req, true);
    if (!accessToken) return null;
    response = await fetch(`${DISCORD_API}/users/@me/guilds`, { headers: { Authorization: `Bearer ${accessToken}` } });
  }
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`Discord permission refresh failed (${response.status}).`);
  const guilds = await response.json() as DiscordGuild[];
  return {
    guilds: guilds.filter((guild) => (BigInt(guild.permissions) & MANAGE_GUILD) === MANAGE_GUILD)
      .map(({ id, name, icon, permissions }) => ({ id, name, icon, permissions })),
    checkedAt: Date.now(),
    accessToken: req.session.discordAccessToken!,
    refreshToken: req.session.discordRefreshToken!,
    tokenExpiresAt: req.session.discordTokenExpiresAt!
  };
}

export async function refreshManagedGuilds(req: Request) {
  if (!req.session.discordUser) return false;
  if ((req.session.managedGuildsCheckedAt ?? 0) > Date.now() - 60_000) return true;
  let task = guildRefreshTasks.get(req.sessionID);
  if (!task) {
    task = loadManagedGuilds(req);
    guildRefreshTasks.set(req.sessionID, task);
    void task.then(() => guildRefreshTasks.delete(req.sessionID), () => guildRefreshTasks.delete(req.sessionID));
  }
  const result = await task;
  if (!result) return false;
  req.session.managedGuilds = result.guilds;
  req.session.managedGuildsCheckedAt = result.checkedAt;
  req.session.discordAccessToken = result.accessToken;
  req.session.discordRefreshToken = result.refreshToken;
  req.session.discordTokenExpiresAt = result.tokenExpiresAt;
  await new Promise<void>((resolve, reject) => req.session.save((error) => error ? reject(error) : resolve()));
  return true;
}

router.get("/discord", (req, res) => {
  if (!env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET) {
    res.status(503).send("Discord OAuth is not configured.");
    return;
  }
  const state = randomBytes(24).toString("hex");
  req.session.oauthState = state;
  const query = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID,
    redirect_uri: env.DISCORD_REDIRECT_URI,
    response_type: "code",
    scope: "identify guilds",
    state
  });
  res.redirect(`https://discord.com/oauth2/authorize?${query}`);
});

router.get("/discord/callback", async (req, res, next) => {
  try {
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    if (!code || !state || !req.session.oauthState || state !== req.session.oauthState) {
      res.redirect(`${env.FRONTEND_URL}/?auth_error=invalid_oauth_state`);
      return;
    }
    const tokenResponse = await fetch(`${DISCORD_API}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: env.DISCORD_CLIENT_ID,
        client_secret: env.DISCORD_CLIENT_SECRET,
        grant_type: "authorization_code",
        code,
        redirect_uri: env.DISCORD_REDIRECT_URI
      })
    });
    if (!tokenResponse.ok) throw new Error(`Discord token exchange failed (${tokenResponse.status}).`);
    const token = await tokenResponse.json() as DiscordToken;
    const headers = { Authorization: `${token.token_type} ${token.access_token}` };
    const [userResponse, guildResponse] = await Promise.all([
      fetch(`${DISCORD_API}/users/@me`, { headers }),
      fetch(`${DISCORD_API}/users/@me/guilds`, { headers })
    ]);
    if (!userResponse.ok || !guildResponse.ok) throw new Error("Could not retrieve Discord user permissions.");
    const [user, guilds] = await Promise.all([
      userResponse.json() as Promise<DiscordUser>,
      guildResponse.json() as Promise<DiscordGuild[]>
    ]);
    const managedGuilds = guilds.filter((guild) => (BigInt(guild.permissions) & MANAGE_GUILD) === MANAGE_GUILD)
      .map(({ id, name, icon, permissions }) => ({ id, name, icon, permissions }));

    await new Promise<void>((resolve, reject) => {
      req.session.regenerate((error) => error ? reject(error) : resolve());
    });
    req.session.discordUser = { id: user.id, username: user.username, globalName: user.global_name, avatar: user.avatar };
    req.session.discordAccessToken = token.access_token;
    req.session.discordRefreshToken = token.refresh_token;
    req.session.discordTokenExpiresAt = Date.now() + token.expires_in * 1000;
    req.session.managedGuilds = managedGuilds;
    req.session.managedGuildsCheckedAt = Date.now();
    await new Promise<void>((resolve, reject) => req.session.save((error) => error ? reject(error) : resolve()));
    res.redirect(`${env.FRONTEND_URL}/dashboard`);
  } catch (error) {
    next(error);
  }
});

apiRouter.get("/me", async (req, res, next) => {
  if (!req.session.discordUser) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }
  try {
    if (!await refreshManagedGuilds(req)) {
      req.session.destroy(() => undefined);
      res.status(401).json({ error: "Your Discord session expired. Sign in again." });
      return;
    }
    res.json({ user: req.session.discordUser, guilds: req.session.managedGuilds ?? [] });
  } catch (error) {
    next(error);
  }
});

apiRouter.post("/logout", async (req, res, next) => {
  const origin = req.get("origin");
  if (!origin || origin !== new URL(env.FRONTEND_URL).origin) {
    res.status(403).json({ error: "Request origin is not allowed." });
    return;
  }
  if (req.session.discordRefreshToken) {
    try {
      const response = await fetch(`${DISCORD_API}/oauth2/token/revoke`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: env.DISCORD_CLIENT_ID,
          client_secret: env.DISCORD_CLIENT_SECRET,
          token: req.session.discordRefreshToken,
          token_type_hint: "refresh_token"
        })
      });
      if (!response.ok) console.error(`Discord token revocation failed (${response.status}).`);
    } catch (error) {
      console.error("Discord token revocation failed during logout:", error);
    }
  }
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie("smp.sid", { domain: env.COOKIE_DOMAIN || undefined, path: "/" });
    res.status(204).end();
  });
});

export default router;
export { apiRouter };
