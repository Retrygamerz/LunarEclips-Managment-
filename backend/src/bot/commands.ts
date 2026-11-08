import {
  SlashCommandBuilder, PermissionFlagsBits, type ChatInputCommandInteraction
} from "discord.js";

export const commands = [
  new SlashCommandBuilder().setName("mute").setDescription("Timeout a member")
    .addUserOption((option) => option.setName("member").setDescription("Member to timeout").setRequired(true))
    .addStringOption((option) => option.setName("duration").setDescription("Examples: 30m, 1d").setRequired(true))
    .addStringOption((option) => option.setName("reason").setDescription("Reason").setMaxLength(1000))
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
  new SlashCommandBuilder().setName("ban").setDescription("Ban a member")
    .addUserOption((option) => option.setName("member").setDescription("Member to ban").setRequired(true))
    .addStringOption((option) => option.setName("reason").setDescription("Reason").setMaxLength(1000))
    .addStringOption((option) => option.setName("duration").setDescription("Optional temporary duration, e.g. 7d"))
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),
  new SlashCommandBuilder().setName("unban").setDescription("Unban a user")
    .addStringOption((option) => option.setName("user_id").setDescription("Discord user ID").setRequired(true))
    .addStringOption((option) => option.setName("reason").setDescription("Reason").setMaxLength(1000))
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),
  new SlashCommandBuilder().setName("kick").setDescription("Kick a member")
    .addUserOption((option) => option.setName("member").setDescription("Member to kick").setRequired(true))
    .addStringOption((option) => option.setName("reason").setDescription("Reason").setMaxLength(1000))
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers),
  new SlashCommandBuilder().setName("softban").setDescription("Ban then unban a member to clear recent messages")
    .addUserOption((option) => option.setName("member").setDescription("Member to softban").setRequired(true))
    .addStringOption((option) => option.setName("reason").setDescription("Reason").setMaxLength(1000))
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),
  new SlashCommandBuilder().setName("warn").setDescription("Record a warning for a member")
    .addUserOption((option) => option.setName("member").setDescription("Member to warn").setRequired(true))
    .addStringOption((option) => option.setName("reason").setDescription("Reason").setRequired(true).setMaxLength(1000))
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
  new SlashCommandBuilder().setName("purge").setDescription("Bulk-delete recent messages")
    .addIntegerOption((option) => option.setName("amount").setDescription("Number of messages, 1-100").setMinValue(1).setMaxValue(100).setRequired(true))
    .addUserOption((option) => option.setName("user").setDescription("Only delete this user's messages"))
    .addStringOption((option) => option.setName("reason").setDescription("Reason").setMaxLength(1000))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),
  new SlashCommandBuilder().setName("ticket-panel").setDescription("Publish the configured ticket panel")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName("whitelist").setDescription("Submit a Minecraft whitelist request")
    .addStringOption((option) => option.setName("username").setDescription("Java Edition username").setRequired(true).setMinLength(3).setMaxLength(16))
].map((command) => command.toJSON());

export type CommandInteraction = ChatInputCommandInteraction;
