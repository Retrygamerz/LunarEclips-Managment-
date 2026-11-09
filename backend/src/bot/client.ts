import { Client, Events, GatewayIntentBits, Partials } from "discord.js";
import { env } from "../config.js";
import { handleInteraction } from "../events/interactionCreate.js";
import { handleMessageCreate } from "../events/messageCreate.js";
import { handleGuildMemberAdd } from "../events/guildMemberAdd.js";
import { startInfractionScheduler } from "../services/infractions.js";
import { startMinecraftMonitor } from "../services/minecraft.js";
import { registerCommands } from "./registerCommands.js";

export function createBotClient() {
  if (!env.DISCORD_BOT_TOKEN) throw new Error("DISCORD_BOT_TOKEN is required to start the bot.");
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent
    ],
    partials: [Partials.Channel, Partials.Message, Partials.GuildMember]
  });

  client.once(Events.ClientReady, (readyClient) => {
    console.info(`Discord bot connected as ${readyClient.user.tag}.`);
    void registerCommands().catch((error: unknown) => console.error("Could not register slash commands:", error));
    startInfractionScheduler(client);
    startMinecraftMonitor(client);
  });
  client.on(Events.InteractionCreate, (interaction) => void handleInteraction(client, interaction));
  client.on(Events.GuildMemberAdd, (member) => {
    void handleGuildMemberAdd(member).catch((error: unknown) => {
      console.error(`Guild member join processing failed for ${member.id} in ${member.guild.id}:`, error);
    });
  });
  client.on(Events.MessageCreate, (message) => {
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
  client.on(Events.Error, (error) => console.error("Discord client error:", error));
  return client;
}
