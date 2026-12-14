import { AttachmentBuilder, EmbedBuilder, PermissionFlagsBits, type GuildMember, type Message } from "discord.js";
import { RecruitmentRecord } from "../models/RecruitmentRecord.js";
import { getGuildConfig } from "../services/config.js";
import { parseMemberId, parseRoleId } from "../services/prefixCommand.js";

function canManage(message: Message, config: Awaited<ReturnType<typeof getGuildConfig>>) {
  return Boolean(message.member?.permissions.has(PermissionFlagsBits.ManageGuild)
    || config.recruitment.whitelistUserIds.includes(message.author.id)
    || message.member?.roles.cache.some((role) => config.recruitment.permissionRoleIds.includes(role.id)));
}

function canRecruit(message: Message, config: Awaited<ReturnType<typeof getGuildConfig>>) {
  return canManage(message, config)
    || config.recruitment.recruiterRoleIds.some((roleId) => message.member?.roles.cache.has(roleId));
}

function csvEscape(value: string) {
  return `"${value.replaceAll('"', '""')}"`;
}

async function updateTierRoles(member: GuildMember, config: Awaited<ReturnType<typeof getGuildConfig>>, count: number) {
  const earned = config.recruitment.tierRoles.filter((tier) => count >= tier.count).map((tier) => tier.roleId);
  const configured = config.recruitment.tierRoles.map((tier) => tier.roleId);
  const add = earned.filter((roleId) => !member.roles.cache.has(roleId));
  const remove = configured.filter((roleId) => !earned.includes(roleId) && member.roles.cache.has(roleId));
  if (add.length) await member.roles.add(add, "Recruitment milestone reached");
  if (remove.length) await member.roles.remove(remove, "Recruitment milestone no longer met");
}

async function logRecruitment(message: Message, config: Awaited<ReturnType<typeof getGuildConfig>>, text: string) {
  if (!config.recruitment.logChannelId) return;
  const channel = await message.guild!.channels.fetch(config.recruitment.logChannelId);
  if (!channel?.isTextBased() || !("send" in channel)) return;
  await channel.send({ embeds: [new EmbedBuilder().setColor(0x5865f2).setDescription(text).setTimestamp()] });
}

async function manageRecruitmentSettings(message: Message, config: Awaited<ReturnType<typeof getGuildConfig>>, args: string[]) {
  const group = args[0]?.toLowerCase();
  const action = args[1]?.toLowerCase();
  if (!group || !action) throw new Error("Usage: `!recruit role|recruiter|permission|whitelist|tier|log|message ...`.");

  if (group === "role" && (action === "set" || action === "clear" || action === "list")) {
    if (action === "list") {
      await message.reply(config.recruitment.teamRoleId ? `Recruit role: <@&${config.recruitment.teamRoleId}>` : "No recruit role configured.");
      return;
    }
    if (action === "clear") config.recruitment.teamRoleId = "";
    else {
      const roleId = parseRoleId(args[2]);
      if (!roleId || !await message.guild!.roles.fetch(roleId)) throw new Error("Mention a valid recruit role.");
      config.recruitment.teamRoleId = roleId;
    }
  } else if (group === "recruiter" || group === "permission") {
    if (action !== "set" && action !== "add" && action !== "remove" && action !== "clear" && action !== "list") {
      throw new Error(`Usage: \`!recruit ${group} add|remove|clear|list @role\`.`);
    }
    const key = group === "recruiter" ? "recruiterRoleIds" : "permissionRoleIds";
    if (action === "list") {
      const ids = config.recruitment[key];
      await message.reply(ids.length ? ids.map((id) => `<@&${id}>`).join(", ") : `No ${group} roles configured.`);
      return;
    }
    if (action === "clear") config.recruitment[key] = [];
    else {
      const roleId = parseRoleId(args[2]);
      if (!roleId || !await message.guild!.roles.fetch(roleId)) throw new Error("Mention a valid server role.");
      config.recruitment[key] = action === "remove"
        ? config.recruitment[key].filter((id) => id !== roleId)
        : [...new Set([...config.recruitment[key], roleId])];
    }
  } else if (group === "whitelist") {
    if (action === "list") {
      await message.reply(config.recruitment.whitelistUserIds.length
        ? config.recruitment.whitelistUserIds.map((id) => `<@${id}>`).join(", ")
        : "Recruitment whitelist is empty.");
      return;
    }
    if (action !== "add" && action !== "remove") throw new Error("Usage: `!recruit whitelist add|remove @user`.");
    const userId = parseMemberId(args[2]);
    if (!userId) throw new Error("Mention a user to add or remove.");
    config.recruitment.whitelistUserIds = action === "add"
      ? [...new Set([...config.recruitment.whitelistUserIds, userId])]
      : config.recruitment.whitelistUserIds.filter((id) => id !== userId);
  } else if (group === "tier") {
    if (action === "list") {
      await message.reply(config.recruitment.tierRoles.length
        ? config.recruitment.tierRoles.map((tier) => `<@&${tier.roleId}> at ${tier.count} recruit(s)`).join("\n")
        : "No recruitment tiers configured.");
      return;
    }
    if (action === "remove") {
      const roleId = parseRoleId(args[2]);
      if (!roleId) throw new Error("Usage: `!recruit tier remove @role`.");
      config.recruitment.tierRoles = config.recruitment.tierRoles.filter((tier) => tier.roleId !== roleId);
    } else if (action === "add") {
      const roleId = parseRoleId(args[2]);
      const count = Number(args[3]);
      if (!roleId || !Number.isInteger(count) || count < 1 || count > 1000) throw new Error("Usage: `!recruit tier add @role <1-1000>`.");
      config.recruitment.tierRoles = [
        ...config.recruitment.tierRoles.filter((tier) => tier.roleId !== roleId),
        { roleId, count }
      ].sort((left, right) => left.count - right.count);
    } else throw new Error("Usage: `!recruit tier add|remove|list ...`.");
  } else if (group === "log") {
    if (action === "clear") config.recruitment.logChannelId = "";
    else if (action === "set") {
      const channelId = args[2]?.match(/^<#(\d{17,20})>$/)?.[1];
      if (!channelId) throw new Error("Usage: `!recruit log set #channel`.");
      config.recruitment.logChannelId = channelId;
    } else throw new Error("Usage: `!recruit log set #channel|clear`.");
  } else if (group === "message") {
    const template = args.slice(1).join(" ").trim();
    if (!template || template.length > 1000) throw new Error("Usage: `!recruit message <template up to 1000 characters>`.");
    config.recruitment.welcomeTemplate = template;
  } else {
    throw new Error("Unknown recruitment setting. Use `!help`.");
  }

  await config.save();
  await message.reply(`Recruitment ${group} settings saved.`);
}

export async function handleRecruitmentCommand(message: Message, name: string, args: string[]) {
  if (!["recruit", "unrecruit", "recruits", "recruit_leaderboard", "recruitlb", "recruit_export"].includes(name)) return false;
  const config = await getGuildConfig(message.guild!.id);
  if (!config.modules.recruitment) throw new Error("Recruitment module is disabled.");

  if (name === "recruit" && args[0] && ["role", "recruiter", "permission", "whitelist", "tier", "log", "message"].includes(args[0].toLowerCase())) {
    if (!canManage(message, config)) throw new Error("You are not allowed to manage recruitment settings.");
    await manageRecruitmentSettings(message, config, args);
    return true;
  }
  if (name === "recruit" || name === "unrecruit") {
    if (!canRecruit(message, config)) throw new Error("You do not have a configured recruiter role or recruitment permission.");
    const userId = parseMemberId(args[0]);
    if (!userId || userId === message.author.id || userId === message.guild!.ownerId) {
      throw new Error(`Usage: \`!${name} @member\` (you cannot recruit or unrecruit yourself or the server owner).`);
    }
    const target = await message.guild!.members.fetch(userId);
    if (name === "recruit") {
      if (!config.recruitment.teamRoleId) throw new Error("Configure the team role with `!recruit role set @role` first.");
      const existing = await RecruitmentRecord.findOne({ guildId: message.guild!.id, userId, active: true });
      if (existing) throw new Error("That member is already recorded as a recruit.");
      await target.roles.add(config.recruitment.teamRoleId, `Recruited by ${message.author.id}`);
      await RecruitmentRecord.findOneAndUpdate(
        { guildId: message.guild!.id, userId },
        { $set: { recruiterId: message.author.id, active: true, joinedAt: new Date() } },
        { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
      );
      const count = await RecruitmentRecord.countDocuments({ guildId: message.guild!.id, recruiterId: message.author.id, active: true });
      await updateTierRoles(message.member!, config, count);
      await message.reply(`Recruited <@${userId}> and assigned <@&${config.recruitment.teamRoleId}>.`);
      const announcement = config.recruitment.welcomeTemplate
        .replaceAll("{user}", `<@${userId}>`)
        .replaceAll("{recruiter}", `<@${message.author.id}>`)
        .replaceAll("{server}", message.guild!.name)
        .slice(0, 1000);
      await logRecruitment(message, config, announcement);
    } else {
      if (!canManage(message, config)) {
        const existing = await RecruitmentRecord.findOne({ guildId: message.guild!.id, userId, active: true });
        if (existing?.recruiterId !== message.author.id) throw new Error("Only the original recruiter or recruitment staff can undo this recruit.");
      }
      const record = await RecruitmentRecord.findOneAndUpdate(
        { guildId: message.guild!.id, userId, active: true },
        { $set: { active: false } }
      );
      if (!record) throw new Error("No active recruitment record exists for that member.");
      if (config.recruitment.teamRoleId && target.roles.cache.has(config.recruitment.teamRoleId)) {
        await target.roles.remove(config.recruitment.teamRoleId, `Recruitment removed by ${message.author.id}`);
      }
      const count = await RecruitmentRecord.countDocuments({ guildId: message.guild!.id, recruiterId: record.recruiterId, active: true });
      const recruiter = await message.guild!.members.fetch(record.recruiterId);
      await updateTierRoles(recruiter, config, count);
      await message.reply(`Removed <@${userId}> from the recruitment roster.`);
      await logRecruitment(message, config, `Recruitment removed for <@${userId}> by <@${message.author.id}>.`);
    }
    return true;
  }

  if (name === "recruit_export" || (name === "recruit" && args[0]?.toLowerCase() === "export")) {
    if (!canManage(message, config)) throw new Error("Recruitment export requires recruitment staff permission.");
    const records = await RecruitmentRecord.find({ guildId: message.guild!.id }).sort({ createdAt: -1 }).lean();
    const rows = ["user_id,recruiter_id,active,joined_at", ...records.map((record) =>
      [record.userId, record.recruiterId, String(record.active), record.joinedAt.toISOString()].map(csvEscape).join(",")
    )];
    await message.reply({ content: `Exported ${records.length} recruitment records.`, files: [new AttachmentBuilder(Buffer.from(rows.join("\r\n")), { name: "recruitment.csv" })] });
    return true;
  }

  if (name === "recruits" || name === "recruit_leaderboard" || name === "recruitlb"
    || (name === "recruit" && args[0]?.toLowerCase() === "leaderboard")) {
    const requestedRecruiter = name === "recruits" && args[0] ? parseMemberId(args[0]) : null;
    const isLeaderboard = name !== "recruits" || args[0] === "leaderboard";
    const grouped = await RecruitmentRecord.aggregate([
      { $match: { guildId: message.guild!.id, active: true, ...(requestedRecruiter ? { recruiterId: requestedRecruiter } : {}) } },
      { $group: { _id: "$recruiterId", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: isLeaderboard ? 10 : 1 }
    ]);
    if (requestedRecruiter && !isLeaderboard) {
      const records = await RecruitmentRecord.find({ guildId: message.guild!.id, recruiterId: requestedRecruiter, active: true }).sort({ joinedAt: -1 }).limit(20);
      await message.reply(records.length
        ? `Recruits by <@${requestedRecruiter}>:\n${records.map((record) => `• <@${record.userId}>`).join("\n")}`
        : "No active recruits found.");
      return true;
    }
    const embed = new EmbedBuilder().setColor(0x5865f2).setTitle("Recruitment leaderboard").setDescription(
      grouped.length ? grouped.map((row, index) => `**${index + 1}.** <@${row._id}> — ${row.count} recruit(s)`).join("\n") : "No recruitment records yet."
    );
    await message.reply({ embeds: [embed] });
    return true;
  }

  const recruiter = await message.guild!.members.fetch(message.author.id);
  const recruited = await RecruitmentRecord.find({ guildId: message.guild!.id, recruiterId: recruiter.id, active: true }).sort({ joinedAt: -1 }).limit(20);
  await message.reply(recruited.length
    ? `Your active recruits:\n${recruited.map((record) => `• <@${record.userId}>`).join("\n")}`
    : "You have no active recruits.");
  return true;
}
