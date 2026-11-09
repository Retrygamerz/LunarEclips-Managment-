import { EmbedBuilder, type Client, type TextChannel } from "discord.js";
import { status } from "minecraft-server-util";
import { GuildConfig } from "../models/GuildConfig.js";
import type { GuildConfigDocument } from "../models/GuildConfig.js";
import type { HydratedDocument } from "mongoose";

const guildSchedule = new Map<string, { lastUpdatedAt: number; signature: string }>();
const SCAN_INTERVAL_MS = 5_000;

async function updateGuildStatus(client: Client, config: HydratedDocument<GuildConfigDocument>) {
  const channel = await client.channels.fetch(config.minecraft.statusChannelId);
  if (!channel?.isTextBased() || !("messages" in channel)) {
    throw new Error(`Minecraft status channel ${config.minecraft.statusChannelId} is unavailable.`);
  }
  const textChannel = channel as TextChannel;
  const displayHost = config.minecraft.displayHost || config.minecraft.host;
  let embed: EmbedBuilder;

  try {
    const result = await status(config.minecraft.host, config.minecraft.port, { timeout: 5000 });
    embed = new EmbedBuilder()
      .setColor(0x57f287)
      .setTitle("Minecraft server status")
      .setDescription(`**Server IP:** \`${displayHost}:${config.minecraft.port}\`\n**Status:** 🟢 Online`)
      .addFields(
        { name: "Players Online", value: `${result.players.online} / ${result.players.max}`, inline: true },
        { name: "Version", value: result.version.name || "Unknown", inline: true },
        { name: "Ping", value: `${result.roundTripLatency} ms`, inline: true }
      )
      .setTimestamp();
  } catch (error) {
    console.error(`Minecraft ping failed for ${config.minecraft.host}:${config.minecraft.port} (guild ${config.guildId}):`, error);
    embed = new EmbedBuilder()
      .setColor(0xed4245)
      .setTitle("Minecraft server status")
      .setDescription(`**Server IP:** \`${displayHost}:${config.minecraft.port}\`\n**Status:** 🔴 Offline`)
      .addFields(
        { name: "Players Online", value: "Unavailable", inline: true },
        { name: "Version", value: "Unavailable", inline: true },
        { name: "Ping", value: "Unavailable", inline: true }
      )
      .setTimestamp();
  }

  if (config.minecraft.statusMessageId) {
    try {
      const message = await textChannel.messages.fetch(config.minecraft.statusMessageId);
      await message.edit({ embeds: [embed] });
      return;
    } catch (error) {
      const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
      if (code !== 10008) throw error;
      console.warn(`Minecraft status message ${config.minecraft.statusMessageId} was deleted; recreating it.`);
    }
  }

  const message = await textChannel.send({ embeds: [embed] });
  config.minecraft.statusMessageId = message.id;
  await config.save();
}

export function startMinecraftMonitor(client: Client) {
  let updateTask: Promise<void> | null = null;
  const update = () => {
    if (updateTask) return updateTask;
    updateTask = performUpdate().finally(() => { updateTask = null; });
    return updateTask;
  };
  const performUpdate = async () => {
    const configurations = await GuildConfig.find({
      "modules.minecraftStatus": true,
      "minecraft.host": { $ne: "" },
      "minecraft.statusChannelId": { $ne: "" }
    }).limit(200);
    const configuredGuilds = new Set(configurations.map((config) => config.guildId));
    for (const guildId of guildSchedule.keys()) {
      if (!configuredGuilds.has(guildId)) guildSchedule.delete(guildId);
    }

    const dueConfigurations = configurations.filter((config) => {
      const intervalMs = config.minecraft.refreshIntervalSeconds * 1000;
      const signature = [
        config.minecraft.host,
        config.minecraft.displayHost,
        config.minecraft.port,
        config.minecraft.statusChannelId,
        config.minecraft.statusMessageId,
        config.minecraft.refreshIntervalSeconds
      ].join(":");
      const scheduled = guildSchedule.get(config.guildId);
      if (scheduled?.signature === signature && Date.now() - scheduled.lastUpdatedAt < intervalMs) return false;
      guildSchedule.set(config.guildId, { lastUpdatedAt: Date.now(), signature });
      return true;
    });

    for (let offset = 0; offset < dueConfigurations.length; offset += 5) {
      await Promise.all(dueConfigurations.slice(offset, offset + 5).map(async (config) => {
        try {
          await updateGuildStatus(client, config);
        } catch (error) {
          console.error(`Minecraft status update failed for guild ${config.guildId}:`, error);
        }
      }));
    }
  };

  void update().catch((error: unknown) => console.error("Minecraft monitor failed:", error));
  const timer = setInterval(() => {
    void update().catch((error: unknown) => console.error("Minecraft monitor failed:", error));
  }, SCAN_INTERVAL_MS);
  timer.unref();
}
