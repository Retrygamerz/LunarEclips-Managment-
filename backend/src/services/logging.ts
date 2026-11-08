import { EmbedBuilder, type Guild, type TextChannel } from "discord.js";
import { getGuildConfig } from "./config.js";

export async function sendAuditLog(guild: Guild, kind: "moderation" | "message", title: string, fields: { name: string; value: string; inline?: boolean }[]) {
  const config = await getGuildConfig(guild.id);
  const channelId = kind === "moderation" ? config?.moderation.modLogChannelId : config?.moderation.messageLogChannelId;
  if (!channelId) return;
  const channel = await guild.channels.fetch(channelId);
  if (!channel?.isTextBased() || !("send" in channel)) return;
  const embed = new EmbedBuilder().setColor(kind === "moderation" ? 0x5865f2 : 0x99aab5).setTitle(title).addFields(fields).setTimestamp();
  await (channel as TextChannel).send({ embeds: [embed] });
}
