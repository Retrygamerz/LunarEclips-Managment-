import "express-session";

declare module "express-session" {
  interface SessionData {
    discordUser?: { id: string; username: string; globalName: string | null; avatar: string | null };
    discordAccessToken?: string;
    discordRefreshToken?: string;
    discordTokenExpiresAt?: number;
    managedGuilds?: Array<{ id: string; name: string; icon: string | null; permissions: string }>;
    oauthState?: string;
    managedGuildsCheckedAt?: number;
  }
}
