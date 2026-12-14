import {
  ActionRowBuilder, EmbedBuilder, PermissionFlagsBits, StringSelectMenuBuilder,
  type Client, type GuildMember, type Message, type TextChannel
} from "discord.js";
import { Infraction, type InfractionDocument } from "../models/Infraction.js";
import { getGuildConfig } from "../services/config.js";
import { parseDuration } from "../services/duration.js";
import { sendAuditLog } from "../services/logging.js";
import { parseMemberId, parsePrefixCommand } from "../services/prefixCommand.js";
import { handleSecurityCommand } from "./securityCommands.js";
import { handleRecruitmentCommand } from "./recruitmentCommands.js";
import { handleTeamCommand } from "./teamCommands.js";
import { handleBroadcastCommand } from "./broadcastCommands.js";

const helpPages = {
  overview: {
    title: "LUNARECLIPS BOT — COMMAND GUIDE",
    description: "Clan server tools for moderation, member support, and server operations. Commands use the `!` prefix.",
    fields: [
      { name: "MODERATION", value: "`!mute @member 30m [reason]` · `!ban @member [reason]` · `!unban <user ID> [reason]` · `!kick @member [reason]` · `!warn @member <reason>` · `!softban @member [reason]` · `!purge <1-100> [@member]`" },
      { name: "SUPPORT", value: "`!ticket-panel` — publish the configured ticket panel." },
      { name: "CLAN TOOLS", value: "`!recruit @member`, `!warping`, `!warattendance`, `!promote`, and `!warroom`." },
      { name: "SECURITY & BROADCASTS", value: "`!sec`, `!whitelist add|remove|list`, `!dmtemplate`, and `!dmrole`." },
      { name: "HELP", value: "`!help` — open this guide. Choose a category below." }
    ]
  },
  moderation: {
    title: "MODERATION — MEMBER ACTIONS",
    description: "Moderation actions require the matching Discord permission and are recorded in the server's infraction log.",
    fields: [
      { name: "MEMBER COMMANDS", value: "`!mute @member 30m [reason]` — timeout (up to 28 days).\n`!ban @member [duration] [reason]` — ban a member, optionally for a limited duration.\n`!unban <user ID> [reason]` — remove a ban.\n`!kick @member [reason]` — remove a member.\n`!softban @member [reason]` — ban and immediately unban, deleting recent messages.\n`!warn @member <reason>` — record a warning." },
      { name: "MESSAGE CLEANUP", value: "`!purge <1-100> [@member]` — remove recent messages. Discord cannot bulk-delete messages older than 14 days." }
    ]
  },
  support: {
    title: "SUPPORT — TICKETS & APPLICATIONS",
    description: "Configure these features in the LunarEclips dashboard before using them.",
    fields: [
      { name: "TICKETS", value: "`!ticket-panel` — publish the interactive support panel in its configured channel. Members can open, claim, close, and request transcripts from ticket controls." },
      { name: "WHITELIST", value: "`!whitelist <username>` — submit a Minecraft Java username for review when whitelist applications are enabled." }
    ]
  },
  server: {
    title: "SERVER — JOIN & AUTOMATION",
    description: "These features are configured in the dashboard and run automatically.",
    fields: [
      { name: "AVAILABLE MODULES", value: "Welcome messages, auto-roles, configurable AutoMod, message/moderation logs, and optional Minecraft server status." },
      { name: "SETUP", value: "Use `!help` for commands. Select a module in the dashboard to configure its channels, roles, and behavior." }
    ]
  },
  security: {
    title: "SECURITY — SHIELDS & AUDIT",
    description: "Security automation is opt-in. The server owner is always trusted; explicitly whitelist other trusted operators.",
    fields: [
      { name: "SHIELDS", value: "`!sec` — show status.\n`!sec autoset` — enable all shields.\n`!sec enable|disable` — master switch.\n`!sec toggle <bot|ban|kick|channel|role|webhook|guild|ping>` — toggle one shield.\n`!whitelist add|remove @user` — manage trusted operators." },
      { name: "RECOVERY", value: "Unauthorized Administrator grants are revoked; deleted roles/channels are restored when the audit actor is known; unauthorized @everyone/@here pings are removed. Ban/kick/webhook/guild shields only log and do not automatically undo those actions." }
    ]
  },
  recruitment: {
    title: "RECRUITMENT — TRACKING & TIERS",
    description: "Recruiting actions, staff roles, and milestone roles are recorded per server.",
    fields: [
      { name: "MEMBER COMMANDS", value: "`!recruit @member` · `!unrecruit @member` · `!recruits [@recruiter]` · `!recruit leaderboard` · `!recruit export`." },
      { name: "SETUP", value: "`!recruit role set @role` · `!recruit recruiter add @role` · `!recruit permission add @role` · `!recruit whitelist add @user` · `!recruit tier add @role <count>` · `!recruit log set #channel`." }
    ]
  },
  broadcasts: {
    title: "DM BROADCASTS — TEMPLATES & SCHEDULING",
    description: "Role-targeted campaigns are permission-gated, rate-limited, capped, and delivery-audited.",
    fields: [
      { name: "TEMPLATES", value: "`!dmtemplate create|edit <name> <message>` · `!dmtemplate list` · `!dmtemplate delete <name>`." },
      { name: "CAMPAIGNS", value: "`!dmrole @role <template-or-message>` · `!dmschedule @role <YYYY-MM-DD HH:mm> <template>` · `!dmschedule list|cancel <id>`." },
      { name: "AUDIT", value: "`!dmlog set #channel|disable` · `!dmdelete @role [1-50]` removes only recorded bot-sent DMs from current role members. Up to 3 campaigns/day, 100 recipients/campaign." }
    ]
  },
  team: {
    title: "TEAM OPERATIONS — ATTENDANCE & WAR",
    description: "Team commands require Manage Server or an explicit team-operator whitelist entry.",
    fields: [
      { name: "ATTENDANCE", value: "`!warattendance start #voice` · `!warattendance stop` · `!ac start [@roles]` · `!ac mark` · `!ac end [session-id]` · `!serious start @roles`." },
      { name: "RANKS & WAR", value: "`!promote @member [levels|max]` · `!demote @member [levels|max]` · `!promote category @low @high` · `!promote sticky @role|clear` · `!war priority @user|remove @user|list`." },
      { name: "TEAM TOOLS", value: "`!warping template create|edit|delete|list ...` · `!team_whitelist add|remove|list @user` · `!pd blacklist role @role` · `!warroom create|delete ...`." }
    ]
  }
} as const;

type HelpCategory = keyof typeof helpPages;

function helpEmbed(category: HelpCategory) {
  const page = helpPages[category];
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(page.title)
    .setDescription(page.description)
    .addFields([...page.fields])
    .setFooter({ text: "LunarEclips Bot • Select a module category to explore" })
    .setTimestamp();
}

export function helpCategoryRow() {
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId("help:category")
      .setPlaceholder("Select a module category to explore…")
      .addOptions(
        { label: "Command overview", value: "overview", description: "All currently available commands" },
        { label: "Moderation", value: "moderation", description: "Timeouts, bans, warnings, and cleanup" },
        { label: "Support", value: "support", description: "Tickets and whitelist applications" },
        { label: "Server modules", value: "server", description: "Welcome, roles, AutoMod, and logs" },
        { label: "Security", value: "security", description: "Shields, trusted operators, and recovery" },
        { label: "Recruitment", value: "recruitment", description: "Recruit tracking, staff, and tiers" },
        { label: "DM broadcasts", value: "broadcasts", description: "Templates, role campaigns, and scheduling" },
        { label: "Team operations", value: "team", description: "Warps, attendance, ranks, and war rooms" }
      )
  );
}

export function helpCategoryEmbed(category: string) {
  if (!(category in helpPages)) throw new Error("Unknown help category.");
  return helpEmbed(category as HelpCategory);
}

async function resolveMember(message: Message, input: string | undefined): Promise<GuildMember> {
  const id = parseMemberId(input);
  if (!id) throw new Error("Mention a server member or provide their Discord user ID.");
  try {
    return await message.guild!.members.fetch(id);
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
    if (code === 10007) throw new Error("That user is not a member of this server.");
    throw error;
  }
}

function ensurePermission(message: Message, permission: bigint) {
  if (!message.member?.permissions.has(permission)) throw new Error("You do not have permission to use this command.");
}

function getReason(args: string[], startAt: number) {
  return args.slice(startAt).join(" ").trim() || "No reason provided";
}

async function saveInfraction(message: Message, type: InfractionDocument["type"], userId: string, reason: string, expiresAt: Date | null = null, metadata: Record<string, unknown> = {}) {
  await Infraction.create({
    guildId: message.guild!.id,
    userId,
    moderatorId: message.author.id,
    type,
    reason,
    expiresAt,
    metadata
  });
}

async function audit(message: Message, title: string, fields: { name: string; value: string; inline?: boolean }[]) {
  try {
    await sendAuditLog(message.guild!, "moderation", title, fields);
  } catch (error) {
    console.error(`Prefix command audit log failed for message ${message.id}:`, error);
    await message.reply("The action completed, but its audit log could not be delivered. Please notify an administrator.");
  }
}

async function handleModeration(message: Message, name: string, args: string[]) {
  const config = await getGuildConfig(message.guild!.id);
  if (!config.modules.moderation) throw new Error("Moderation commands are currently disabled.");

  if (name === "purge") {
    ensurePermission(message, PermissionFlagsBits.ManageMessages);
    const amount = Number(args[0]);
    if (!Number.isInteger(amount) || amount < 1 || amount > 100) throw new Error("Usage: `!purge <1-100> [@member]`");
    const filterUserId = args[1] ? parseMemberId(args[1]) : null;
    if (args[1] && !filterUserId) throw new Error("Mention a valid member to filter messages.");
    if (!message.channel.isTextBased() || !("bulkDelete" in message.channel) || !("messages" in message.channel)) {
      throw new Error("This command can only be used in a text channel.");
    }
    const channel = message.channel as TextChannel;
    const fetched = await channel.messages.fetch({ limit: 100 });
    const selected = [...fetched.values()]
      .filter((entry) => entry.id !== message.id && (!filterUserId || entry.author.id === filterUserId))
      .slice(0, amount);
    const deleted = selected.length ? await channel.bulkDelete(selected, true) : null;
    const count = deleted?.size ?? 0;
    await saveInfraction(message, "purge", filterUserId ?? message.author.id, `Purged ${count} messages`, null, { deletedCount: count, channelId: channel.id });
    const response = await message.reply(`Deleted ${count} recent message${count === 1 ? "" : "s"}.`);
    setTimeout(() => void response.delete().catch((error: unknown) => console.error("Could not remove purge confirmation:", error)), 5_000);
    await audit(message, "Messages purged", [
      { name: "Moderator", value: `<@${message.author.id}>`, inline: true },
      { name: "Channel", value: `<#${channel.id}>`, inline: true },
      { name: "Deleted", value: String(count), inline: true }
    ]);
    return;
  }

  if (name === "unban") {
    ensurePermission(message, PermissionFlagsBits.BanMembers);
    const id = parseMemberId(args[0]) ?? args[0];
    if (!id || !/^\d{17,20}$/.test(id)) throw new Error("Usage: `!unban <user ID> [reason]`");
    const reason = getReason(args, 1);
    await message.guild!.members.unban(id, reason);
    await saveInfraction(message, "unban", id, reason);
    await message.reply(`Unbanned user \`${id}\`.`);
    await audit(message, "Member unban", [
      { name: "Moderator", value: `<@${message.author.id}>`, inline: true },
      { name: "Target user ID", value: id, inline: true },
      { name: "Reason", value: reason }
    ]);
    return;
  }

  const target = await resolveMember(message, args[0]);
  const banDuration = name === "ban" && args[1] && /^\d+\s*[smhdw]/i.test(args[1]) ? args[1] : null;
  const reasonStart = name === "mute" || banDuration ? 2 : 1;
  const reason = getReason(args, reasonStart);
  if (target.id === message.author.id || target.id === message.guild!.ownerId) throw new Error("You cannot use this command on that member.");

  if (name === "mute") {
    ensurePermission(message, PermissionFlagsBits.ModerateMembers);
    if (!args[1]) throw new Error("Usage: `!mute @member <duration> [reason]`");
    const duration = parseDuration(args[1]);
    await target.timeout(duration * 1000, reason);
    await saveInfraction(message, "mute", target.id, reason, new Date(Date.now() + duration * 1000));
    await message.reply(`Timed out <@${target.id}> for ${args[1]}.`);
  } else if (name === "ban") {
    ensurePermission(message, PermissionFlagsBits.BanMembers);
    const expiresAt = banDuration ? new Date(Date.now() + parseDuration(banDuration) * 1000) : null;
    await message.guild!.members.ban(target.id, { reason, deleteMessageSeconds: 0 });
    await saveInfraction(message, "ban", target.id, reason, expiresAt);
    await message.reply(`Banned <@${target.id}>${banDuration ? ` for ${banDuration}` : ""}.`);
  } else if (name === "kick") {
    ensurePermission(message, PermissionFlagsBits.KickMembers);
    await target.kick(reason);
    await saveInfraction(message, "kick", target.id, reason);
    await message.reply(`Kicked <@${target.id}>.`);
  } else if (name === "softban") {
    ensurePermission(message, PermissionFlagsBits.BanMembers);
    await message.guild!.members.ban(target.id, { reason, deleteMessageSeconds: 604800 });
    await message.guild!.members.unban(target.id, `Softban complete: ${reason}`);
    await saveInfraction(message, "softban", target.id, reason);
    await message.reply(`Softbanned <@${target.id}>.`);
  } else if (name === "warn") {
    ensurePermission(message, PermissionFlagsBits.ModerateMembers);
    if (args.length < 2) throw new Error("Usage: `!warn @member <reason>`");
    await saveInfraction(message, "warn", target.id, reason);
    try {
      await target.send(`You received a warning in **${message.guild!.name}**: ${reason}`);
    } catch (error) {
      console.error(`Could not DM warning to ${target.id}:`, error);
    }
    await message.reply(`Warned <@${target.id}>: ${reason}`);
  } else {
    throw new Error("Unknown command. Use `!help` to see available commands.");
  }
  await audit(message, `Member ${name}`, [
    { name: "Moderator", value: `<@${message.author.id}>`, inline: true },
    { name: "Target", value: `<@${target.id}> (${target.id})`, inline: true },
    { name: "Reason", value: reason },
    ...(name === "mute" ? [{ name: "Duration", value: args[1]!, inline: true }] : [])
  ]);
}

export async function handlePrefixCommand(client: Client, message: Message) {
  if (!message.guild || message.author.bot) return;
  const parsed = parsePrefixCommand(message.content);
  if (!parsed) return;
  console.info(`Prefix command received: ${parsed.name} in guild ${message.guild.id}.`);

  try {
    const { name, args } = parsed;
    if (name === "help") {
      const reply = await message.reply({ embeds: [helpEmbed("overview")], components: [helpCategoryRow()] });
      console.info(`Prefix help reply sent: ${reply.id}.`);
      return;
    }
    if (await handleSecurityCommand(message, name, args)) return;
    if (await handleRecruitmentCommand(message, name, args)) return;
    if (await handleTeamCommand(message, name, args)) return;
    if (await handleBroadcastCommand(client, message, name, args)) return;
    if (["mute", "ban", "unban", "kick", "softban", "warn", "purge"].includes(name)) {
      await handleModeration(message, name, args);
      return;
    }
    if (name === "ticket-panel") {
      if (!message.member?.permissions.has(PermissionFlagsBits.ManageGuild)) throw new Error("Manage Server permission is required.");
      const { publishTicketPanel } = await import("../services/tickets.js");
      await publishTicketPanel(message.guild);
      await message.reply("Ticket panel published.");
      return;
    }
    await message.reply("Unknown command. Use `!help` to see available commands.");
  } catch (error) {
    console.error(`Prefix command failed (${message.id}):`, error);
    const response = error instanceof Error ? error.message : "The command failed unexpectedly. Please contact an administrator.";
    await message.reply(response);
  }
}
