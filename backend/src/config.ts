import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1),
  SESSION_SECRET: z.string().min(24),
  DISCORD_BOT_TOKEN: z.string().optional().default(""),
  DISCORD_CLIENT_ID: z.string().optional().default(""),
  DISCORD_CLIENT_SECRET: z.string().optional().default(""),
  DISCORD_REDIRECT_URI: z.string().url().default("http://localhost:4000/auth/discord/callback"),
  FRONTEND_URL: z.string().url().transform((value) => new URL(value).origin).default("http://localhost:3000"),
  COOKIE_DOMAIN: z.string().optional().default(""),
  COMMAND_GUILD_ID: z.string().optional().default(""),
  MINECRAFT_HOST: z.string().optional().default(""),
  MINECRAFT_PORT: z.coerce.number().int().min(1).max(65535).default(25565),
  RCON_HOST: z.string().optional().default(""),
  RCON_PORT: z.coerce.number().int().positive().default(25575),
  RCON_PASSWORD: z.string().optional().default("")
});

export const env = envSchema.parse(process.env);
