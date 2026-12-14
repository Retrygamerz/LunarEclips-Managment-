import {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder,
  PermissionFlagsBits, type GuildMember, type Message
} from "discord.js";
import type { HydratedDocument } from "mongoose";
import { TeamSession, type TeamSessionDocument } from "../models/TeamSession.js";
import { getGuildConfig } from "../services/config.js";
import { parseChannelId, parseMemberId, parseRoleId } from "../services/prefixCommand.js";

type TeamConfig = Awaited<ReturnType<typeof getGuildConfig>>;

function requireManager(message: Message) {
  if (!message.member?.permissions.has(PermissionFlagsBits.ManageGuild)) throw new Error("Manage Server permission is required.");
}

function requireOperator(message: Message, config: TeamConfig) {
  if (message.member?.permissions.has(PermissionFlagsBits.ManageGuild)) return;
  if (!config.teamOps.operatorWhitelistUserIds.includes(message.author.id)) throw new Error("You are not on the team-operator whitelist.");
}

async function closeSession(message: Message, session: HydratedDocument<TeamSessionDocument>, title: string) {
  session.status = "ended";
  session.endedAt = new Date();
  await session.save();
  const present = new Set(session.participantIds);
  const missing = session.eligibleUserIds.filter((id) => !present.has(id));
  const report = [
    `${title} report for ${message.guild!.name}`,
    `Session: ${session.id}`,
    `Started: ${session.startedAt.toISOString()}`,
    `Ended: ${session.endedAt.toISOString()}`,
    `Eligible members cached at start: ${session.eligibleUserIds.length}`,
    `Checked in / attended: ${session.participantIds.length}`,
    `Missing from cached eligible list: ${missing.length}`,
    "",
    "Present:",
    ...session.participantIds.map((id) => `<@${id}> (${id})`),
    "",
    "Missing:",
    ...missing.map((id) => `<@${id}> (${id})`)
  ].join("\n");
  await message.reply({
    content: `${title} ended. Present: ${session.participantIds.length}; not checked in: ${missing.length}.`,
    files: [new AttachmentBuilder(Buffer.from(report), { name: `${session.kind}-${session.id}.txt` })],
    ...(session.kind === "active-check" && session.roleIds.length
      ? { components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`ac:purge:${session.id}`).setLabel("Purge non-respondents").setStyle(ButtonStyle.Danger)
      )] }
      : {})
  });
  const logChannelId = session.kind === "attendance" ? (await getGuildConfig(message.guild!.id)).teamOps.attendanceLogChannelId : (await getGuildConfig(message.guild!.id)).teamOps.logChannelId;
  if (logChannelId) {
    const channel = await message.guild!.channels.fetch(logChannelId);
    if (channel?.isTextBased() && "send" in channel) {
      await channel.send({ files: [new AttachmentBuilder(Buffer.from(report), { name: `${session.kind}-${session.id}.txt` })] });
    }
  }
}

async function handleAttendance(message: Message, config: TeamConfig, args: string[]) {
  const operation = args[0]?.toLowerCase();
  requireOperator(message, config);
  if (operation === "start") {
    const channelId = parseChannelId(args[1]);
    if (!channelId) throw new Error("Usage: `!warattendance start <voice-channel>`.");
    const channel = await message.guild!.channels.fetch(channelId);
    if (!channel?.isVoiceBased()) {
      throw new Error("Choose a voice or stage channel.");
    }
    const active = await TeamSession.exists({ guildId: message.guild!.id, kind: "attendance", status: "active" });
    if (active) throw new Error("An attendance session is already running. Stop it before starting another.");
    const participants = [...channel.members.values()].filter((member) => !member.user.bot).map((member) => member.id);
    const session = await TeamSession.create({
      guildId: message.guild!.id,
      kind: "attendance",
      channelId,
      createdBy: message.author.id,
      participantIds: participants,
      eligibleUserIds: [...message.guild!.members.cache.values()].filter((member) => !member.user.bot).map((member) => member.id)
    });
    await message.reply(`Live attendance started for <#${channelId}>. Session ID: \`${session.id}\`. Use \`!warattendance stop\` to finalize.`);
    return;
  }
  if (operation === "stop") {
    const session = await TeamSession.findOne({ guildId: message.guild!.id, kind: "attendance", status: "active" });
    if (!session) throw new Error("No attendance session is active.");
    await closeSession(message, session, "Attendance");
    return;
  }
  throw new Error("Usage: `!warattendance start <voice-channel>` or `!warattendance stop`.");
}

async function handleActiveCheck(message: Message, config: TeamConfig, args: string[], strict: boolean) {
  const operation = args[0]?.toLowerCase();
  if (operation === "mark") {
    const session = await TeamSession.findOne({ guildId: message.guild!.id, kind: "active-check", status: "active" }).sort({ startedAt: -1 });
    if (!session) throw new Error("There is no active check running.");
    if (session.roleIds.length && !message.member?.roles.cache.some((role) => session.roleIds.includes(role.id))) {
      throw new Error("Your roles are not included in this active check.");
    }
    if (!session.participantIds.includes(message.author.id)) {
      session.participantIds.push(message.author.id);
      await session.save();
    }
    await message.reply("Your active-check response has been recorded.");
    return;
  }
  requireOperator(message, config);
  if (operation === "start") {
    const roleIds = args.slice(1).map(parseRoleId).filter((id): id is string => Boolean(id));
    if (strict && !roleIds.length) throw new Error("Usage: `!serious start <role mentions>`.");
    if (args.length > 1 && roleIds.length !== args.length - 1) throw new Error("Mention each role to include in the check.");
    const existing = await TeamSession.exists({ guildId: message.guild!.id, kind: "active-check", status: "active" });
    if (existing) throw new Error("An active check is already running.");
    const eligible = [...message.guild!.members.cache.values()]
      .filter((member) => !member.user.bot && (!roleIds.length || member.roles.cache.some((role) => roleIds.includes(role.id))))
      .map((member) => member.id);
    const session = await TeamSession.create({
      guildId: message.guild!.id,
      kind: "active-check",
      channelId: message.channelId,
      createdBy: message.author.id,
      roleIds,
      eligibleUserIds: eligible
    });
    await message.reply(`Active check started${strict ? " (strict mode)" : ""}. Eligible members: ${eligible.length} cached. Respond with \`!ac mark\`. Session: \`${session.id}\`.`);
    return;
  }
  if (operation === "end") {
    const session = await TeamSession.findOne({
      guildId: message.guild!.id,
      kind: "active-check",
      status: "active",
      ...(args[1] ? { _id: args[1] } : {})
    });
    if (!session) throw new Error("No matching active check was found.");
    await closeSession(message, session, "Active check");
    return;
  }
  if (operation === "unstrip") {
    if (args[1] !== "role") throw new Error("Usage: `!ac unstrip role @role|list`.");
    if (args[2] === "list") {
      await message.reply(config.teamOps.protectedRoleIds.length
        ? `Protected from role purges: ${config.teamOps.protectedRoleIds.map((id) => `<@&${id}>`).join(", ")}`
        : "No roles are protected from team cleanup.");
      return;
    }
    const roleId = parseRoleId(args[2]);
    if (!roleId) throw new Error("Usage: `!ac unstrip role @role|list`.");
    config.teamOps.protectedRoleIds = [...new Set([...config.teamOps.protectedRoleIds, roleId])];
    await config.save();
    await message.reply(`Role <@&${roleId}> is now protected from team cleanup.`);
    return;
  }
  throw new Error(strict
    ? "Usage: `!serious start <roles>` or `!ac end [session ID]`."
    : "Usage: `!ac start [roles]`, `!ac mark`, `!ac end [session ID]`, or `!ac unstrip role @role`.");
}

async function handleWarping(message: Message, config: TeamConfig, args: string[]) {
  const operation = args[0]?.toLowerCase();
  if (operation === "template") {
    requireManager(message);
    const action = args[1]?.toLowerCase();
    const name = args[2]?.toLowerCase();
    if (action === "list") {
      await message.reply(config.teamOps.warpTemplates.length
        ? config.teamOps.warpTemplates.map((template) => `**${template.name}** — ${template.content}`).join("\n")
        : "No warp templates configured.");
      return;
    }
    if (action === "create") {
      if (!name || !/^[a-z0-9_-]{1,40}$/.test(name)) throw new Error("Usage: `!warping template create <name>`.");
      if (config.teamOps.warpTemplates.some((template) => template.name === name)) throw new Error("That template already exists.");
      config.teamOps.warpTemplates.push({ name, content: "Join the voice channel now." });
    } else if (action === "edit") {
      const content = args.slice(3).join(" ").trim();
      const template = config.teamOps.warpTemplates.find((entry) => entry.name === name);
      if (!template || !content || content.length > 2000) throw new Error("Usage: `!warping template edit <name> <message>`.");
      template.content = content;
    } else if (action === "delete") {
      if (!name) throw new Error("Usage: `!warping template delete <name>`.");
      config.teamOps.warpTemplates = config.teamOps.warpTemplates.filter((entry) => entry.name !== name);
    } else throw new Error("Usage: `!warping template create|edit|delete|list ...`.");
    await config.save();
    await message.reply(`Warp template ${action === "delete" ? "deleted" : "saved"}.`);
    return;
  }

  requireOperator(message, config);
  if (!config.teamOps.warpTemplates.length) throw new Error("Create a template first with `!warping template create <name>`.");
  if (args.length < 3) throw new Error("Usage: `!warping <@role...|NONE> <template> <#channel>`.");
  const channelId = parseChannelId(args[args.length - 1]);
  const templateName = args[args.length - 2]?.toLowerCase();
  const roleTokens = args.slice(0, -2);
  const roleIds = roleTokens[0]?.toLowerCase() === "none" ? [] : roleTokens.map(parseRoleId).filter((id): id is string => Boolean(id));
  if (!channelId || (roleTokens[0]?.toLowerCase() !== "none" && roleIds.length !== roleTokens.length)) {
    throw new Error("Mention one or more roles (or use `NONE`) and a text channel.");
  }
  const template = config.teamOps.warpTemplates.find((entry) => entry.name === templateName);
  if (!template) throw new Error(`Unknown template \`${templateName}\`. Use \`!warping template list\`.`);
  const channel = await message.guild!.channels.fetch(channelId);
  if (!channel?.isVoiceBased()) throw new Error("The final argument must be a voice or stage channel.");
  if (!message.channel.isTextBased() || !("send" in message.channel)) throw new Error("Warp announcements require a text channel.");
  const roleMentions = roleIds.map((roleId) => `<@&${roleId}>`).join(" ");
  const body = template.content.replaceAll("{roles}", roleMentions || "Everyone").replaceAll("{server}", message.guild!.name);
  await message.channel.send({
    content: roleMentions || undefined,
    embeds: [new EmbedBuilder().setColor(0x5865f2).setDescription(body)],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setLabel("Join voice channel").setStyle(ButtonStyle.Link).setURL(`https://discord.com/channels/${message.guild!.id}/${channelId}`)
    )],
    allowedMentions: { roles: roleIds, parse: [] }
  });
  await message.reply(`Warp announcement sent with a join link to <#${channelId}>.`);
}

async function handlePromotion(message: Message, config: TeamConfig, operation: "promote" | "demote", args: string[]) {
  if (args[0]?.toLowerCase() === "category") {
    if (operation !== "promote") throw new Error("Use `!promote category @low @high` to configure the rank ladder.");
    requireManager(message);
    const roles = args.slice(1).map(parseRoleId).filter((id): id is string => Boolean(id));
    if (!roles.length || roles.length !== args.length - 1) throw new Error(`Usage: \`!${operation} category @role1 @role2 ...\` (lowest to highest).`);
    config.teamOps.promotionRoleIds = [...new Set(roles)];
    await config.save();
    await message.reply(`Promotion ladder saved: ${roles.map((id) => `<@&${id}>`).join(" → ")}.`);
    return;
  }
  if (args[0]?.toLowerCase() === "sticky") {
    if (operation !== "promote") throw new Error("Use `!promote sticky @role|clear` to configure a sticky role.");
    requireManager(message);
    if (args[1]?.toLowerCase() === "clear") config.teamOps.stickyRoleId = "";
    else {
      const roleId = parseRoleId(args[1]);
      if (!roleId || !await message.guild!.roles.fetch(roleId)) throw new Error(`Usage: \`!${operation} sticky @role|clear\`.`);
      config.teamOps.stickyRoleId = roleId;
    }
    await config.save();
    await message.reply(config.teamOps.stickyRoleId ? `Sticky role set to <@&${config.teamOps.stickyRoleId}>.` : "Sticky role cleared.");
    return;
  }
  if (!message.member?.permissions.has(PermissionFlagsBits.ManageRoles)) throw new Error("Manage Roles permission is required.");
  if (!config.teamOps.promotionRoleIds.length) throw new Error(`Configure the role ladder with \`!promote category @low @high\` first.`);
  const userId = parseMemberId(args[0]);
  if (!userId) throw new Error(`Usage: \`!${operation} @member [levels|max] [reason]\`.`);
  const target = await message.guild!.members.fetch(userId);
  if (target.id === message.guild!.ownerId || target.id === message.author.id || !target.manageable) {
    throw new Error("That member cannot be changed by this bot.");
  }
  const levels = config.teamOps.promotionRoleIds;
  const current = Math.max(-1, ...levels.map((id, index) => target.roles.cache.has(id) ? index : -1));
  const rawCount = args[1]?.toLowerCase();
  const moveCount = rawCount === "max" ? levels.length : rawCount && /^\d+$/.test(rawCount) ? Number(rawCount) : 1;
  const reasonStart = rawCount === "max" || (rawCount && /^\d+$/.test(rawCount)) ? 2 : 1;
  const reason = args.slice(reasonStart).join(" ").trim() || `${operation} by ${message.author.id}`;
  if (moveCount < 1 || moveCount > levels.length) throw new Error("Promotion level count must be between 1 and the number of configured levels, or `max`.");
  const next = operation === "promote" ? Math.min(levels.length - 1, current + moveCount) : Math.max(-1, current - moveCount);
  if (next === current) throw new Error(operation === "promote" ? "Member is already at the top rank." : "Member has no rank to remove.");
  const nextRoleId = next >= 0 ? levels[next]! : "";
  if (nextRoleId && !target.roles.cache.has(nextRoleId)) await target.roles.add(nextRoleId, reason);
  const removeIds = levels.filter((id) => id !== nextRoleId && target.roles.cache.has(id));
  if (removeIds.length) await target.roles.remove(removeIds, reason);
  if (operation === "promote" && config.teamOps.stickyRoleId && !target.roles.cache.has(config.teamOps.stickyRoleId)) {
    await target.roles.add(config.teamOps.stickyRoleId, "Persistent promotion role");
  }
  await message.reply(`${operation === "promote" ? "Promoted" : "Demoted"} <@${target.id}>${next >= 0 ? ` to <@&${levels[next]}>` : " below the configured ladder"}.`);
}

async function handleTeamWhitelist(message: Message, config: TeamConfig, args: string[]) {
  requireManager(message);
  const action = args[0]?.toLowerCase();
  if (action === "list") {
    await message.reply(config.teamOps.operatorWhitelistUserIds.length
      ? config.teamOps.operatorWhitelistUserIds.map((id) => `<@${id}>`).join(", ")
      : "Team operator whitelist is empty; only Manage Server users can operate team tools.");
    return;
  }
  if (action !== "add" && action !== "remove") throw new Error("Usage: `!team_whitelist add|remove|list @user`.");
  const userId = parseMemberId(args[1]);
  if (!userId) throw new Error(`Usage: \`!team_whitelist ${action} @user\`.`);
  config.teamOps.operatorWhitelistUserIds = action === "add"
    ? [...new Set([...config.teamOps.operatorWhitelistUserIds, userId])]
    : config.teamOps.operatorWhitelistUserIds.filter((id) => id !== userId);
  await config.save();
  await message.reply(`User <@${userId}> ${action === "add" ? "added to" : "removed from"} team operators.`);
}

async function handleWarPriority(message: Message, config: TeamConfig, args: string[]) {
  requireOperator(message, config);
  const action = args[0]?.toLowerCase();
  if (action === "list") {
    await message.reply(config.teamOps.priorityUserIds.length
      ? `War priority: ${config.teamOps.priorityUserIds.map((id) => `<@${id}>`).join(", ")}`
      : "No war-priority holders.");
    return;
  }
  const userId = parseMemberId(args[action === "remove" ? 1 : 0]);
  if (!userId) throw new Error("Usage: `!war priority @user`, `!war priority remove @user`, or `!war priority list`.");
  config.teamOps.priorityUserIds = action === "remove"
    ? config.teamOps.priorityUserIds.filter((id) => id !== userId)
    : [...new Set([...config.teamOps.priorityUserIds, userId])];
  await config.save();
  await message.reply(`War priority ${action === "remove" ? "removed from" : "granted to"} <@${userId}>.`);
}

async function handleWarRoom(message: Message, config: TeamConfig, args: string[]) {
  requireOperator(message, config);
  const action = args[0]?.toLowerCase();
  if (!message.member?.permissions.has(PermissionFlagsBits.ManageChannels)) throw new Error("Manage Channels permission is required.");
  if (action === "create") {
    const name = args.slice(1).join("-").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 90);
    if (!name) throw new Error("Usage: `!warroom create <room-name>`.");
    if (!config.teamOps.teamRoleId) throw new Error("Configure the team role in the dashboard before creating a war room.");
    const overwrites = [
      { id: message.guild!.id, deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect] },
      { id: config.teamOps.teamRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak] }
    ];
    const channel = await message.guild!.channels.create({
      name,
      type: ChannelType.GuildVoice,
      parent: config.teamOps.warRoomCategoryId || undefined,
      permissionOverwrites: overwrites,
      reason: `Private team war room created by ${message.author.id}`
    });
    await message.reply(`Private team war room created: <#${channel.id}>.`);
    return;
  }
  if (action === "delete") {
    const channelId = parseChannelId(args[1]);
    if (!channelId) throw new Error("Usage: `!warroom delete <voice-channel>`.");
    const channel = await message.guild!.channels.fetch(channelId);
    if (!channel || channel.type !== ChannelType.GuildVoice || (config.teamOps.warRoomCategoryId && channel.parentId !== config.teamOps.warRoomCategoryId)) {
      throw new Error("That is not a configured team war room.");
    }
    await channel.delete(`Team war room deleted by ${message.author.id}`);
    await message.reply("War room deleted.");
    return;
  }
  throw new Error("Usage: `!warroom create <name>` or `!warroom delete <voice-channel>`.");
}

export async function recordAttendanceVoiceState(oldChannelId: string | null, newChannelId: string | null, guildId: string, user: GuildMember["user"]) {
  if (oldChannelId === newChannelId) return;
  const target = newChannelId ?? oldChannelId;
  if (!target || user.bot) return;
  const session = await TeamSession.findOne({ guildId, kind: "attendance", channelId: target, status: "active" });
  if (!session || newChannelId !== target || session.participantIds.includes(user.id)) return;
  session.participantIds.push(user.id);
  await session.save();
}

export async function handleTeamCommand(message: Message, name: string, args: string[]) {
  const commands = ["warattendance", "attendance", "ac", "serious", "warping", "promote", "demote", "pd", "team_whitelist", "team", "war", "warroom"];
  if (!commands.includes(name)) return false;
  const config = await getGuildConfig(message.guild!.id);
  if (!config.modules.teamOps || !config.teamOps.enabled) throw new Error("Team operations are disabled.");

  if (name === "warattendance" || name === "attendance") await handleAttendance(message, config, args);
  else if (name === "ac") await handleActiveCheck(message, config, args, false);
  else if (name === "serious") await handleActiveCheck(message, config, args, true);
  else if (name === "warping") await handleWarping(message, config, args);
  else if (name === "promote" || name === "demote") await handlePromotion(message, config, name, args);
  else if (name === "team_whitelist") await handleTeamWhitelist(message, config, args);
  else if (name === "war" && args[0]?.toLowerCase() === "priority") await handleWarPriority(message, config, args.slice(1));
  else if (name === "warroom") await handleWarRoom(message, config, args);
  else if (name === "team" && args[0]?.toLowerCase() === "log") {
    requireManager(message);
    const action = args[1]?.toLowerCase();
    if (action === "clear") config.teamOps.logChannelId = "";
    else if (action === "set") {
      const channelId = parseChannelId(args[2]);
      if (!channelId) throw new Error("Usage: `!team log set #channel|clear`.");
      config.teamOps.logChannelId = channelId;
    } else throw new Error("Usage: `!team log set #channel|clear`.");
    await config.save();
    await message.reply("Team audit log settings saved.");
  } else if (name === "pd") {
    requireManager(message);
    const group = args[0]?.toLowerCase();
    if (!group) {
      await message.reply(`PD log channel: ${config.teamOps.pdChannelId ? `<#${config.teamOps.pdChannelId}>` : "not set"}\nBlacklisted roles: ${config.teamOps.pdBlacklistRoleIds.length ? config.teamOps.pdBlacklistRoleIds.map((id) => `<@&${id}>`).join(", ") : "none"}`);
      return true;
    }
    if (group === "channel") {
      if (args[1]?.toLowerCase() === "clear") config.teamOps.pdChannelId = "";
      else if (args[1]?.toLowerCase() === "set") {
        const channelId = parseChannelId(args[2]);
        if (!channelId) throw new Error("Usage: `!pd channel set #channel|clear`.");
        config.teamOps.pdChannelId = channelId;
      } else throw new Error("Usage: `!pd channel set #channel|clear`.");
      await config.save();
      await message.reply("PD channel settings saved.");
      return true;
    }
    if (group !== "blacklist") throw new Error("Usage: `!pd channel set #channel|clear` or `!pd blacklist role|remove|list ...`.");
    if (args[1]?.toLowerCase() === "list") {
      await message.reply(config.teamOps.pdBlacklistRoleIds.length
        ? config.teamOps.pdBlacklistRoleIds.map((id) => `<@&${id}>`).join(", ")
        : "No roles are excluded from PD calculations.");
      return true;
    }
    const action = args[1]?.toLowerCase();
    const roleId = parseRoleId(args[2]);
    if (!roleId || (action !== "role" && action !== "remove")) throw new Error("Usage: `!pd blacklist role @role` or `!pd blacklist remove @role`.");
    config.teamOps.pdBlacklistRoleIds = action === "remove"
      ? config.teamOps.pdBlacklistRoleIds.filter((id) => id !== roleId)
      : [...new Set([...config.teamOps.pdBlacklistRoleIds, roleId])];
    await config.save();
    await message.reply(`PD blacklist updated for <@&${roleId}>.`);
  } else {
    throw new Error(`Unknown team operation. Use \`!help\` for ${name} usage.`);
  }
  return true;
}
