import { Infraction } from "../models/Infraction.js";
import { env } from "../config.js";
import { Client } from "discord.js";
import { getGuildConfig } from "./config.js";
import { EmbedBuilder } from "discord.js";
import { sendAuditLog } from "./logging.js";

export function startInfractionScheduler(client: Client) {
  let expirationTask: Promise<void> | null = null;
  const expire = () => {
    if (expirationTask) return expirationTask;
    expirationTask = expireDueInfractions().finally(() => { expirationTask = null; });
    return expirationTask;
  };
  const expireDueInfractions = async () => {
    const due = await Infraction.find({ active: true, expiresAt: { $lte: new Date(), $ne: null } }).limit(50);
    for (const infraction of due) {
      try {
        if (infraction.type === "ban") {
          const guild = await client.guilds.fetch(infraction.guildId);
          await guild.members.unban(infraction.userId, "Temporary ban expired");
          try {
            await sendAuditLog(guild, "moderation", "Temporary ban expired", [
              { name: "User", value: `<@${infraction.userId}> (${infraction.userId})`, inline: true },
              { name: "Action", value: "Automatic unban", inline: true },
              { name: "Original reason", value: infraction.reason }
            ]);
          } catch (error) {
            console.error(`Expiry audit log failed for infraction ${infraction.id}:`, error);
          }
        } else if (infraction.type === "mute") {
          const guild = await client.guilds.fetch(infraction.guildId);
          try {
            await sendAuditLog(guild, "moderation", "Timeout expired", [
              { name: "User", value: `<@${infraction.userId}> (${infraction.userId})`, inline: true },
              { name: "Original reason", value: infraction.reason }
            ]);
          } catch (error) {
            console.error(`Expiry audit log failed for infraction ${infraction.id}:`, error);
          }
        }
        infraction.active = false;
        await infraction.save();
      } catch (error) {
        const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
        if (code === 10026) {
          infraction.active = false;
          await infraction.save();
        } else {
          console.error(`Could not expire ban ${infraction.id}:`, error);
        }
      }
    }
  };
  void expire().catch((error: unknown) => console.error("Infraction scheduler failed:", error));
  const timer = setInterval(() => {
    void expire().catch((error: unknown) => console.error("Infraction scheduler failed:", error));
  }, 30_000);
  timer.unref();
}

export async function syncWhitelist(client: Client, guildId: string, username: string, add: boolean) {
  if (!env.RCON_HOST || !env.RCON_PASSWORD) throw new Error("RCON is not configured on the backend.");
  const { Rcon } = await import("rcon-client");
  const connection = await Rcon.connect({ host: env.RCON_HOST, port: env.RCON_PORT, password: env.RCON_PASSWORD, timeout: 5000 });
  try {
    const response = await connection.send(`${add ? "whitelist add" : "whitelist remove"} ${username}`);
    const channelId = (await getGuildConfig(guildId))?.moderation.modLogChannelId;
    if (channelId) {
      try {
        const guild = await client.guilds.fetch(guildId);
        const channel = await guild.channels.fetch(channelId);
        if (channel?.isTextBased() && "send" in channel) {
          await channel.send({ embeds: [new EmbedBuilder().setColor(add ? 0x57f287 : 0xed4245).setTitle(`Whitelist ${add ? "updated" : "removed"}`).setDescription(`\`${username}\` — ${response.slice(0, 1000)}`).setTimestamp()] });
        }
      } catch (error) {
        console.error(`Whitelist audit log failed for guild ${guildId}:`, error);
      }
    }
  } finally {
    connection.end();
  }
}
