import { EmbedBuilder, type Client, type TextChannel } from "discord.js";
import { GuildConfig } from "../models/GuildConfig.js";
import { pingMinecraftServer } from "./minecraftPing.js";

export function startMinecraftMonitor(client: Client) {
  let updateTask: Promise<void> | null = null;
  const update = () => {
    if (updateTask) return updateTask;
    updateTask = performUpdate().finally(() => { updateTask = null; });
    return updateTask;
  };
  const performUpdate = async () => {
    const configurations = await GuildConfig.find({
      "minecraft.host": { $ne: "" },
      "minecraft.statusChannelId": { $ne: "" }
    }).limit(200);
    for (const config of configurations) {
      try {
        const result = await pingMinecraftServer(config.minecraft.host, config.minecraft.port, 5000);
        const channel = await client.channels.fetch(config.minecraft.statusChannelId);
        if (!channel?.isTextBased() || !("messages" in channel)) continue;
        const embed = new EmbedBuilder()
          .setColor(0x57f287)
          .setTitle("Minecraft server is online")
          .setDescription(`**${config.minecraft.host}:${config.minecraft.port}**`)
          .addFields(
            { name: "Players", value: `${result.players.online}/${result.players.max}`, inline: true },
            { name: "Version", value: result.version || "Unknown", inline: true },
            { name: "Ping", value: `${result.roundTripLatency} ms`, inline: true }
          )
          .setTimestamp();
        const textChannel = channel as TextChannel;
        if (config.minecraft.statusMessageId) {
          try {
            await (await textChannel.messages.fetch(config.minecraft.statusMessageId)).edit({ embeds: [embed] });
            continue;
          } catch (error) {
            const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
            if (code !== 10008) throw error;
          }
        }
        const message = await textChannel.send({ embeds: [embed] });
        config.minecraft.statusMessageId = message.id;
        await config.save();
      } catch (error) {
        console.error(`Minecraft status update failed for guild ${config.guildId}:`, error);
        try {
          const channel = await client.channels.fetch(config.minecraft.statusChannelId);
          if (channel?.isTextBased() && "send" in channel) {
            const embed = new EmbedBuilder().setColor(0xed4245).setTitle("Minecraft server is offline").setDescription(`Could not reach ${config.minecraft.host}:${config.minecraft.port}.`).setTimestamp();
            if (config.minecraft.statusMessageId) await (channel as TextChannel).messages.edit(config.minecraft.statusMessageId, { embeds: [embed] });
            else {
              const message = await (channel as TextChannel).send({ embeds: [embed] });
              config.minecraft.statusMessageId = message.id;
              await config.save();
            }
          }
        } catch (reportError) {
          console.error(`Could not publish Minecraft status for guild ${config.guildId}:`, reportError);
        }
      }
    }
  };
  void update().catch((error: unknown) => console.error("Minecraft monitor failed:", error));
  const timer = setInterval(() => void update().catch((error: unknown) => console.error("Minecraft monitor failed:", error)), 60_000);
  timer.unref();
}
