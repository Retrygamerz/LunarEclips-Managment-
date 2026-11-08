import {
  ActionRowBuilder, PermissionFlagsBits, StringSelectMenuBuilder,
  type Client, type TextChannel, type ButtonInteraction, type Interaction
} from "discord.js";
import { Infraction } from "../models/Infraction.js";
import { Ticket } from "../models/Ticket.js";
import { WhitelistRequest } from "../models/WhitelistRequest.js";
import { getGuildConfig } from "../services/config.js";
import { parseDuration } from "../services/duration.js";
import { sendAuditLog } from "../services/logging.js";
import {
  closeTicket, createTicket, deleteTicket, logTicket, publishTicketPanel, sendTicketTranscript, isTicketStaff
} from "../services/tickets.js";
import { syncWhitelist } from "../services/infractions.js";
import type { CommandInteraction } from "../bot/commands.js";

function reason(interaction: CommandInteraction) {
  return interaction.options.getString("reason")?.trim() || "No reason provided";
}

async function saveInfraction(interaction: CommandInteraction, type: string, userId: string, why: string, expiresAt: Date | null = null, metadata: Record<string, unknown> = {}) {
  await Infraction.create({
    guildId: interaction.guildId!,
    userId,
    moderatorId: interaction.user.id,
    type,
    reason: why,
    expiresAt,
    metadata
  });
}

async function sendCommandAudit(interaction: CommandInteraction, title: string, fields: { name: string; value: string; inline?: boolean }[]) {
  try {
    await sendAuditLog(interaction.guild!, "moderation", title, fields);
  } catch (error) {
    console.error(`Moderation audit log failed for interaction ${interaction.id}:`, error);
    await interaction.followUp({ content: "The action completed, but its audit log could not be delivered. Please notify an administrator.", ephemeral: true });
  }
}

async function requirePermission(interaction: CommandInteraction, permission: bigint) {
  if (!interaction.memberPermissions?.has(permission)) throw new Error("You do not have permission to use this command.");
}

async function handleCommand(interaction: CommandInteraction) {
  if (!interaction.guild || !interaction.guildId) throw new Error("This command can only be used in a server.");
  const config = await getGuildConfig(interaction.guildId);
  const command = interaction.commandName;
  if (["mute", "ban", "unban", "kick", "softban", "warn", "purge"].includes(command) && !config?.modules.moderation) {
    throw new Error("Moderation commands are currently disabled.");
  }
  if (command === "ticket-panel") {
    await requirePermission(interaction, PermissionFlagsBits.ManageGuild);
    await publishTicketPanel(interaction.guild);
    await interaction.editReply({ content: "Ticket panel published." });
    return;
  }
  if (command === "whitelist") {
    if (!config?.minecraft.whitelistEnabled) throw new Error("Whitelist applications are disabled for this server.");
    const username = interaction.options.getString("username", true);
    if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) throw new Error("Use a valid Java Edition username (3-16 letters, numbers, or underscores).");
    const existing = await WhitelistRequest.findOne({ guildId: interaction.guildId, discordUserId: interaction.user.id, status: "pending" });
    if (existing) throw new Error("You already have a pending whitelist application.");
    const request = await WhitelistRequest.create({ guildId: interaction.guildId, discordUserId: interaction.user.id, minecraftUsername: username });
    await interaction.editReply({ content: `Whitelist request submitted for **${username}** (request ${request.id}).` });
    return;
  }

  if (command === "purge") {
    await requirePermission(interaction, PermissionFlagsBits.ManageMessages);
    const channel = interaction.channel;
    if (!channel?.isTextBased() || !("bulkDelete" in channel) || !("messages" in channel)) throw new Error("This command requires a text channel.");
    const amount = interaction.options.getInteger("amount", true);
    const user = interaction.options.getUser("user");
    const fetched = await (channel as TextChannel).messages.fetch({ limit: 100 });
    const selected = [...fetched.values()].filter((message) => !user || message.author.id === user.id).slice(0, amount);
    const deleted = selected.length ? await (channel as TextChannel).bulkDelete(selected, true) : null;
    const deletedCount = deleted?.size ?? 0;
    const why = reason(interaction);
    await saveInfraction(interaction, "purge", user?.id ?? interaction.user.id, why, null, { deletedCount, channelId: channel.id });
    await interaction.editReply({ content: `Deleted ${deletedCount} recent message${deletedCount === 1 ? "" : "s"}.` });
    await sendCommandAudit(interaction, "Messages purged", [
      { name: "Moderator", value: `<@${interaction.user.id}>`, inline: true },
      { name: "Channel", value: `<#${channel.id}>`, inline: true },
      { name: "Deleted", value: String(deletedCount), inline: true },
      { name: "Reason", value: why }
    ]);
    return;
  }

  if (command === "unban") {
    await requirePermission(interaction, PermissionFlagsBits.BanMembers);
    const userId = interaction.options.getString("user_id", true);
    const why = reason(interaction);
    await interaction.guild.members.unban(userId, why);
    await saveInfraction(interaction, "unban", userId, why);
    await interaction.editReply({ content: `Unbanned user \`${userId}\`.` });
    await sendCommandAudit(interaction, "Member unban", [
      { name: "Moderator", value: `<@${interaction.user.id}>`, inline: true },
      { name: "Target user ID", value: userId, inline: true },
      { name: "Reason", value: why }
    ]);
    return;
  }

  const targetUser = interaction.options.getUser("member", true);
  const target = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
  const why = reason(interaction);
  if (command === "mute") {
    await requirePermission(interaction, PermissionFlagsBits.ModerateMembers);
    if (!target) throw new Error("That member is no longer in this server.");
    const duration = parseDuration(interaction.options.getString("duration", true));
    await target.timeout(duration * 1000, why);
    const expiresAt = new Date(Date.now() + duration * 1000);
    await saveInfraction(interaction, "mute", target.id, why, expiresAt);
    await interaction.editReply({ content: `Timed out <@${target.id}> for ${interaction.options.getString("duration")}.` });
  } else if (command === "ban") {
    await requirePermission(interaction, PermissionFlagsBits.BanMembers);
    const durationText = interaction.options.getString("duration");
    const expiresAt = durationText ? new Date(Date.now() + parseDuration(durationText) * 1000) : null;
    await interaction.guild.members.ban(targetUser.id, { reason: why, deleteMessageSeconds: 0 });
    await saveInfraction(interaction, "ban", targetUser.id, why, expiresAt);
    await interaction.editReply({ content: `Banned ${targetUser.tag}${durationText ? ` for ${durationText}` : ""}.` });
  } else if (command === "kick") {
    await requirePermission(interaction, PermissionFlagsBits.KickMembers);
    if (!target) throw new Error("That member is no longer in this server.");
    await target.kick(why);
    await saveInfraction(interaction, "kick", target.id, why);
    await interaction.editReply({ content: `Kicked ${target.user.tag}.` });
  } else if (command === "softban") {
    await requirePermission(interaction, PermissionFlagsBits.BanMembers);
    await interaction.guild.members.ban(targetUser.id, { reason: why, deleteMessageSeconds: 604800 });
    await interaction.guild.members.unban(targetUser.id, `Softban complete: ${why}`);
    await saveInfraction(interaction, "softban", targetUser.id, why);
    await interaction.editReply({ content: `Softbanned ${targetUser.tag}.` });
  } else if (command === "warn") {
    await requirePermission(interaction, PermissionFlagsBits.ModerateMembers);
    if (!target) throw new Error("That member is no longer in this server.");
    await saveInfraction(interaction, "warn", target.id, why);
    try {
      await target.send(`You received a warning in **${interaction.guild.name}**: ${why}`);
    } catch (error) {
      console.error(`Could not DM warning to ${target.id}:`, error);
    }
    await interaction.editReply({ content: `Warned <@${target.id}>: ${why}` });
  } else {
    throw new Error("Unknown command.");
  }
  await sendCommandAudit(interaction, `Member ${command}`, [
    { name: "Moderator", value: `<@${interaction.user.id}>`, inline: true },
    { name: "Target", value: `<@${targetUser.id}> (${targetUser.id})`, inline: true },
    { name: "Reason", value: why },
    ...(command === "mute" ? [{ name: "Duration", value: interaction.options.getString("duration", true), inline: true }] : [])
  ]);
}

async function handleButton(interaction: ButtonInteraction) {
  if (!interaction.guild) throw new Error("This action must be used in a server.");
  if (interaction.customId === "ticket:open") {
    const config = await getGuildConfig(interaction.guild.id);
    if (!config || !config.modules.tickets || !config.tickets.categories.length) throw new Error("Tickets are currently unavailable.");
    const picker = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
      new StringSelectMenuBuilder().setCustomId("ticket:category").setPlaceholder("Choose a support category")
        .addOptions(config.tickets.categories.slice(0, 25).map((category) => ({
          label: category.label,
          value: category.id,
          description: category.description || category.label,
          ...(category.emoji ? { emoji: category.emoji } : {})
        })))
    );
    await interaction.editReply({ content: "What do you need help with?", components: [picker] });
    return;
  }
  if (!interaction.channel?.isTextBased() || !("messages" in interaction.channel)) throw new Error("Ticket actions require a text channel.");
  const channel = interaction.channel as TextChannel;
  const ticket = await Ticket.findOne({ channelId: channel.id });
  if (!ticket) throw new Error("This is not a registered ticket channel.");
  const isOpener = ticket.openerId === interaction.user.id;
  const config = await getGuildConfig(interaction.guild.id);
  const roleStaff = Boolean(config?.tickets.staffRoleId && (await interaction.guild.members.fetch(interaction.user.id)).roles.cache.has(config.tickets.staffRoleId));
  const isStaff = roleStaff || Boolean(interaction.memberPermissions && isTicketStaff(interaction.memberPermissions));
  if (interaction.customId === "ticket:claim") {
    if (!isStaff) throw new Error("Only ticket staff can claim tickets.");
    if (ticket.claimedBy) throw new Error(`This ticket is already claimed by <@${ticket.claimedBy}>.`);
    ticket.claimedBy = interaction.user.id;
    await ticket.save();
    await logTicket(interaction.guild, "Ticket claimed", `#${channel.name} claimed by <@${interaction.user.id}>.`, 0x5865f2);
    await interaction.editReply({ content: `Ticket claimed by <@${interaction.user.id}>.` });
  } else if (interaction.customId === "ticket:transcript") {
    if (!isStaff && !isOpener) throw new Error("Only the ticket opener or staff can request a transcript.");
    const files = await sendTicketTranscript(channel);
    await interaction.editReply({ content: "Transcript downloads:", files: [...files] });
  } else if (interaction.customId === "ticket:close") {
    if (!isStaff && !isOpener) throw new Error("Only the ticket opener or staff can close this ticket.");
    await closeTicket(channel, interaction.user.id);
    await interaction.editReply({ content: "Ticket closed." });
  } else if (interaction.customId === "ticket:delete") {
    if (!isStaff) throw new Error("Only ticket staff can delete tickets.");
    await interaction.editReply({ content: "Deleting ticket…" });
    await deleteTicket(channel);
  }
}

export async function handleInteraction(client: Client, interaction: Interaction) {
  try {
    if (interaction.isChatInputCommand()) {
      await interaction.deferReply({ ephemeral: true });
      await handleCommand(interaction);
      return;
    }
    if (interaction.isButton() && interaction.customId.startsWith("ticket:")) {
      await interaction.deferReply({ ephemeral: interaction.customId !== "ticket:claim" });
      await handleButton(interaction);
      return;
    }
    if (interaction.isStringSelectMenu() && interaction.customId === "ticket:category") {
      if (!interaction.guild) throw new Error("This action must be used in a server.");
      await interaction.deferReply({ ephemeral: true });
      const channel = await createTicket(interaction.guild, interaction.user.id, interaction.values[0]!);
      await interaction.editReply({ content: `Your ticket is ready: <#${channel.id}>` });
      return;
    }
  } catch (error) {
    console.error(`Interaction failed (${interaction.id}):`, error);
    const message = error instanceof Error ? error.message : "The action failed unexpectedly. Please contact an administrator.";
    if (interaction.isRepliable()) {
      if (interaction.deferred) await interaction.editReply({ content: message });
      else if (interaction.replied) await interaction.followUp({ content: message, ephemeral: true });
      else await interaction.reply({ content: message, ephemeral: true });
    }
  }
}
