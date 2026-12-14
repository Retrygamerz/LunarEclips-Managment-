import {
  ActionRowBuilder, PermissionFlagsBits, StringSelectMenuBuilder,
  type ButtonInteraction, type Client, type Interaction, type StringSelectMenuInteraction, type TextChannel
} from "discord.js";
import { TeamSession } from "../models/TeamSession.js";
import { Ticket } from "../models/Ticket.js";
import { getGuildConfig } from "../services/config.js";
import {
  closeTicket, createTicket, deleteTicket, logTicket, publishTicketPanel, sendTicketTranscript, isTicketStaff
} from "../services/tickets.js";
import { helpCategoryEmbed, helpCategoryRow } from "./prefixCommands.js";

async function handleButton(interaction: ButtonInteraction) {
  if (!interaction.guild) throw new Error("This action must be used in a server.");
  if (interaction.customId.startsWith("ac:purge:")) {
    const sessionId = interaction.customId.slice("ac:purge:".length);
    if (!/^[a-f\d]{24}$/i.test(sessionId)) throw new Error("Invalid active-check ID.");
    const session = await TeamSession.findOne({
      _id: sessionId,
      guildId: interaction.guild!.id,
      kind: "active-check",
      status: "ended"
    });
    if (!session || !session.roleIds.length) throw new Error("This ended active check has no eligible roles to purge.");
    const config = await getGuildConfig(interaction.guild.id);
    const isOperator = Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)
      || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
      || config.teamOps.operatorWhitelistUserIds.includes(interaction.user.id));
    if (!isOperator) throw new Error("Manage Roles or team-operator access is required.");
    const participants = new Set(session.participantIds);
    const missingIds = session.eligibleUserIds.filter((id) => !participants.has(id));
    if (missingIds.length > 100) throw new Error("This check has more than 100 non-respondents. Use the attached report and remove roles in smaller, reviewed batches.");
    let updated = 0;
    for (const userId of missingIds) {
      const member = await interaction.guild.members.fetch({ user: userId, force: true }).catch((error: unknown) => {
        const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
        if (code === 10007) return null;
        throw error;
      });
      if (!member || member.user.bot || !member.manageable) continue;
      const removable = session.roleIds.filter((roleId) => member.roles.cache.has(roleId) && !config.teamOps.protectedRoleIds.includes(roleId));
      if (!removable.length) continue;
      await member.roles.remove(removable, `Active-check non-response; session ${session.id}`);
      updated += 1;
    }
    await interaction.editReply({ content: `Removed the active-check roles from ${updated} manageable non-respondent(s).` });
    return;
  }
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

async function handleSelectMenu(interaction: StringSelectMenuInteraction) {
  if (interaction.customId === "help:category") {
    await interaction.update({
      embeds: [helpCategoryEmbed(interaction.values[0]!)],
      components: [helpCategoryRow()]
    });
    return;
  }
  if (interaction.customId !== "ticket:category") return;
  if (!interaction.guild) throw new Error("This action must be used in a server.");
  await interaction.deferReply({ ephemeral: true });
  const channel = await createTicket(interaction.guild, interaction.user.id, interaction.values[0]!);
  await interaction.editReply({ content: `Your ticket is ready: <#${channel.id}>` });
}

export async function handleInteraction(_client: Client, interaction: Interaction) {
  try {
    if (interaction.isButton() && (interaction.customId.startsWith("ticket:") || interaction.customId.startsWith("ac:purge:"))) {
      await interaction.deferReply({ ephemeral: interaction.customId !== "ticket:claim" });
      await handleButton(interaction);
      return;
    }
    if (interaction.isStringSelectMenu() && ["ticket:category", "help:category"].includes(interaction.customId)) {
      await handleSelectMenu(interaction);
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
