import { GuildConfig } from "../models/GuildConfig.js";
import type { GuildConfigDocument } from "../models/GuildConfig.js";
import type { HydratedDocument } from "mongoose";
import { env } from "../config.js";

const cache = new Map<string, { expiresAt: number; value: HydratedDocument<GuildConfigDocument> }>();
const CACHE_MS = 5_000;

export async function getGuildConfig(guildId: string) {
  const cached = cache.get(guildId);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const config = await GuildConfig.findOneAndUpdate(
    { guildId },
    { $setOnInsert: { guildId } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
  );
  if (!config) throw new Error(`Could not load configuration for guild ${guildId}.`);
  if (!config.minecraft.host && !config.minecraft.statusChannelId && env.MINECRAFT_HOST) {
    config.minecraft.host = env.MINECRAFT_HOST;
    config.minecraft.port = env.MINECRAFT_PORT;
    await config.save();
  }
  cache.set(guildId, { value: config, expiresAt: Date.now() + CACHE_MS });
  return config;
}

export function invalidateGuildConfig(guildId: string) {
  cache.delete(guildId);
}
