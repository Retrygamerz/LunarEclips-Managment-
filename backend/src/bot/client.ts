import { Client, Events, GatewayIntentBits, Partials } from "discord.js";
import { env } from "../config.js";
import { handleInteraction } from "../events/interactionCreate.js";
import { handleMessageCreate } from "../events/messageCreate.js";
import { handleGuildMemberAdd } from "../events/guildMemberAdd.js";
import { startInfractionScheduler } from "../services/infractions.js";
import { startMinecraftMonitor } from "../services/minecraft.js";
import { handleProtectedChannelDelete, handleProtectedRoleDelete, handleSecurityAuditEntry } from "../services/security.js";
import { startBroadcastScheduler } from "../services/broadcasts.js";
import { recordAttendanceVoiceState } from "../events/teamCommands.js";
import { registerCommands } from "./registerCommands.js";

export function createBotClient(attemptId: string) {
  if (!env.DISCORD_BOT_TOKEN) throw new Error("DISCORD_BOT_TOKEN is required to start the bot.");
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildModeration,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent
    ],
    rest: {
      rejectOnRateLimit: ["/gateway/bot"],
      retries: 0,
      timeout: 15_000
    },
    partials: [Partials.Channel, Partials.Message, Partials.GuildMember]
  });

  client.once(Events.ClientReady, (readyClient) => {
    console.info(`[${attemptId}] Discord connection successful as ${readyClient.user.tag}.`);
    void registerCommands().catch((error: unknown) => console.error("Could not clear obsolete slash commands:", error));
    startInfractionScheduler(client);
    startMinecraftMonitor(client);
    startBroadcastScheduler(client);
  });
  client.on(Events.InteractionCreate, (interaction) => void handleInteraction(client, interaction));
  client.on(Events.GuildMemberAdd, (member) => {
    void handleGuildMemberAdd(member).catch((error: unknown) => {
      console.error(`Guild member join processing failed for ${member.id} in ${member.guild.id}:`, error);
    });
    client.on(Events.GuildRoleDelete, (role) => {
      void handleProtectedRoleDelete(role).catch((error: unknown) => {
        console.error(`Role deletion shield failed for ${role.id} in ${role.guild.id}:`, error);
      });
    });
    client.on(Events.ChannelDelete, (channel) => {
      if (!("guild" in channel) || !("permissionOverwrites" in channel)) return;
      void handleProtectedChannelDelete(channel).catch((error: unknown) => {
        console.error(`Channel deletion shield failed for ${channel.id} in ${channel.guild.id}:`, error);
      });
      client.on(Events.VoiceStateUpdate, (oldState, newState) => {
        const user = newState.member?.user ?? oldState.member?.user;
        if (!user) return;
        void recordAttendanceVoiceState(oldState.channelId, newState.channelId, newState.guild.id, user)
          .catch((error: unknown) => console.error(`Attendance update failed for ${user.id}:`, error));
      });
      client.on(Events.GuildAuditLogEntryCreate, (entry, guild) => {
        void handleSecurityAuditEntry(entry, guild)
          .catch((error: unknown) => console.error(`Security audit handling failed in guild ${guild.id}:`, error));
      });
    });
  });
  client.on(Events.MessageCreate, (message) => {
    if (
      message.guild && !message.author.bot &&
      (message.content.startsWith("!") || (!message.content && !message.attachments.size && !message.embeds.length))
    ) {
      console.info(
        `Guild message event received (contentLength=${message.content.length}, startsWithPrefix=${message.content.startsWith("!")}).`
      );
    }
    void handleMessageCreate(client, message).catch((error: unknown) => console.error("Message processing failed:", error));
  });
  client.on(Events.MessageUpdate, async (oldMessage, newMessage) => {
    try {
      if (newMessage.partial) newMessage = await newMessage.fetch();
      if (!newMessage.guild || newMessage.author?.bot) return;
      const before = oldMessage.partial ? "(uncached message)" : oldMessage.content;
      if (before === newMessage.content) return;
      const { sendAuditLog } = await import("../services/logging.js");
      await sendAuditLog(newMessage.guild, "message", "Message edited", [
        { name: "Author", value: `<@${newMessage.author.id}> (${newMessage.author.id})`, inline: true },
        { name: "Channel", value: `<#${newMessage.channelId}>`, inline: true },
        { name: "Before", value: before.slice(0, 1000) || "(empty)" },
        { name: "After", value: newMessage.content.slice(0, 1000) || "(empty)" }
      ]);
    } catch (error) {
      console.error("Message edit logging failed:", error);
    }
  });
  client.on(Events.MessageDelete, async (message) => {
    try {
      if (message.partial) return;
      if (!message.guild || message.author?.bot) return;
      const { sendAuditLog } = await import("../services/logging.js");
      await sendAuditLog(message.guild, "message", "Message deleted", [
        { name: "Author", value: message.author ? `<@${message.author.id}> (${message.author.id})` : "Unknown", inline: true },
        { name: "Channel", value: `<#${message.channelId}>`, inline: true },
        { name: "Content", value: message.content.slice(0, 1000) || "(empty)" }
      ]);
    } catch (error) {
      console.error("Message delete logging failed:", error);
    }
  });
  client.on(Events.Error, (error) => console.error(`[${attemptId}] Discord client error:`, error));
  client.on(Events.ShardError, (error, shardId) => {
    console.error(`[${attemptId}] Discord gateway shard ${shardId} error:`, error);
  });
  client.on(Events.ShardDisconnect, (closeEvent, shardId) => {
    console.error(
      `[${attemptId}] Discord gateway shard ${shardId} disconnected (${closeEvent.code}): ${closeEvent.reason || "no reason provided"}.`
    );
  });
  client.on(Events.Debug, (message) => {
    const detail = message.replace(/\s+/g, " ").trim();
    if (
      detail.includes("Preparing to connect to the gateway") ||
      detail.includes("Fetched Gateway Information") ||
      detail.includes("Session Limit Information") ||
      detail.includes("Connecting to wss://")
    ) {
      console.info(`[${attemptId}] Discord connection: ${detail}`);
    }
  });
  return client;
}
