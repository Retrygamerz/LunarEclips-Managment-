import { PermissionFlagsBits, type Client, type Message } from "discord.js";
import { DmCampaign } from "../models/DmCampaign.js";
import { getGuildConfig } from "../services/config.js";
import { cancelScheduledCampaign, createCampaign, purgeCampaignDms } from "../services/broadcasts.js";
import { parseScheduledDate } from "../services/dateTime.js";
import { parseChannelId, parseRoleId } from "../services/prefixCommand.js";

function requireManager(message: Message) {
  if (!message.member?.permissions.has(PermissionFlagsBits.ManageGuild)) throw new Error("Manage Server permission is required.");
}

async function campaignTemplate(message: Message, name: string) {
  const config = await getGuildConfig(message.guild!.id);
  return config.broadcasts.templates.find((template) => template.name === name);
}

export async function handleBroadcastCommand(client: Client, message: Message, name: string, args: string[]) {
  if (!["dmtemplate", "dmt", "dmrole", "roledm", "broadcast", "dmschedule", "dmsched", "dmlog", "dmdelete", "dmdel", "dmel", "dmclean", "dmpurge"].includes(name)) return false;
  const config = await getGuildConfig(message.guild!.id);
  if (!config.modules.broadcasts || !config.broadcasts.enabled) throw new Error("DM broadcasts are disabled in this server.");

  if (name === "dmtemplate" || name === "dmt") {
    requireManager(message);
    const operation = args[0]?.toLowerCase();
    const templateName = args[1]?.toLowerCase();
    if (operation === "list") {
      await message.reply(config.broadcasts.templates.length
        ? config.broadcasts.templates.map((template) => `**${template.name}** — ${template.content}`).join("\n")
        : "No DM templates saved yet.");
      return true;
    }
    if (operation === "create" || operation === "edit") {
      const content = args.slice(2).join(" ").trim();
      if (!templateName || !/^[a-z0-9_-]{1,40}$/.test(templateName) || !content || content.length > 2000) {
        throw new Error(`Usage: \`!${name} ${operation} <name> <message up to 2000 characters>\`.`);
      }
      const existing = config.broadcasts.templates.find((template) => template.name === templateName);
      if (operation === "create" && existing) throw new Error("That template already exists; use edit to change it.");
      if (operation === "edit" && !existing) throw new Error("Template not found; use create to add it.");
      config.broadcasts.templates = operation === "edit"
        ? config.broadcasts.templates.map((template) => template.name === templateName ? { ...template, content } : template)
        : [...config.broadcasts.templates, { name: templateName, content }];
      await config.save();
      await message.reply(`DM template **${templateName}** ${operation === "create" ? "created" : "updated"}.`);
      return true;
    }
    if (operation === "delete" || operation === "del") {
      if (!templateName) throw new Error("Usage: `!dmtemplate delete <name>`.");
      const before = config.broadcasts.templates.length;
      config.broadcasts.templates = config.broadcasts.templates.filter((template) => template.name !== templateName);
      if (config.broadcasts.templates.length === before) throw new Error("Template not found.");
      await config.save();
      await message.reply(`DM template **${templateName}** deleted.`);
      return true;
    }
    throw new Error(`Usage: \`!${name} create|edit|delete|list ...\`.`);
  }

  if (name === "dmlog") {
    requireManager(message);
    const action = args[0]?.toLowerCase();
    if (action === "disable" || action === "clear") config.broadcasts.logChannelId = "";
    else if (action === "set") {
      const channelId = parseChannelId(args[1]);
      if (!channelId) throw new Error("Usage: `!dmlog set #channel|disable`.");
      config.broadcasts.logChannelId = channelId;
    } else throw new Error("Usage: `!dmlog set #channel|disable`.");
    await config.save();
    await message.reply("DM campaign audit logging settings saved.");
    return true;
  }

  if (name === "dmschedule" || name === "dmsched") {
    requireManager(message);
    const operation = args[0]?.toLowerCase();
    if (operation === "list") {
      const campaigns = await DmCampaign.find({ guildId: message.guild!.id, status: "scheduled" }).sort({ scheduledAt: 1 }).limit(20);
      await message.reply(campaigns.length
        ? campaigns.map((campaign) => `\`${campaign.id}\` — <t:${Math.floor(campaign.scheduledAt.getTime() / 1000)}:F> — <@&${campaign.roleId}>`).join("\n")
        : "No scheduled DM campaigns.");
      return true;
    }
    if (operation === "cancel") {
      if (!args[1] || !/^[a-f\d]{24}$/i.test(args[1])) throw new Error("Usage: `!dmschedule cancel <campaign ID>`.");
      const campaign = await cancelScheduledCampaign(message.guild!.id, args[1]);
      await message.reply(`Scheduled campaign \`${campaign.id}\` cancelled.`);
      return true;
    }
    const roleId = parseRoleId(args[0]);
    if (!roleId) throw new Error("Usage: `!dmschedule <@role> <ISO time with timezone> <template>`.");
    const splitLocalDate = /^\d{4}-\d{2}-\d{2}$/.test(args[1] ?? "");
    if (args.length !== (splitLocalDate ? 4 : 3)) {
      throw new Error("Usage: `!dmschedule @role <YYYY-MM-DD HH:mm> <template>` (local time uses the configured timezone).");
    }
    const localInput = splitLocalDate ? `${args[1]} ${args[2] ?? ""}` : args[1] ?? "";
    const templateName = args[splitLocalDate ? 3 : 2] ?? "";
    const scheduledAt = parseScheduledDate(localInput, config.broadcasts.timezone);
    const template = await campaignTemplate(message, templateName);
    if (!template) throw new Error("Choose an existing template name from `!dmtemplate list`.");
    const campaign = await createCampaign({
      guildId: message.guild!.id,
      roleId,
      content: template.content,
      createdBy: message.author.id,
      scheduledAt
    });
    await message.reply(`Campaign scheduled for <t:${Math.floor(scheduledAt.getTime() / 1000)}:F>. ID: \`${campaign.id}\`.`);
    return true;
  }

  if (["dmdelete", "dmdel", "dmel", "dmclean", "dmpurge"].includes(name)) {
    requireManager(message);
    const roleId = parseRoleId(args[0]);
    const limit = Number(args[1] ?? 5);
    if (!roleId || !Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new Error(`Usage: \`!${name} @role [1-50]\`. This only deletes bot DMs recorded by this system.`);
    }
    const deleted = await purgeCampaignDms(client, message.guild!.id, roleId, limit);
    await message.reply(`Removed ${deleted} recorded bot DM${deleted === 1 ? "" : "s"} from current members of <@&${roleId}>.`);
    return true;
  }

  requireManager(message);
  const roleIds: string[] = [];
  let endOfRoles = 0;
  while (args[endOfRoles]) {
    const roleId = parseRoleId(args[endOfRoles]);
    if (!roleId) break;
    roleIds.push(roleId);
    endOfRoles += 1;
  }
  if (!roleIds.length || roleIds.length > 5) throw new Error(`Usage: \`!${name} @role [@role...] <template-name|message>\` (up to 5 roles).`);
  const roles = await Promise.all(roleIds.map((id) => message.guild!.roles.fetch(id)));
  if (roles.some((role) => !role || role.id === message.guild!.id)) throw new Error("Select valid, non-everyone roles.");
  const contentOrTemplate = args.slice(endOfRoles).join(" ").trim();
  const template = config.broadcasts.templates.find((entry) => entry.name === contentOrTemplate.toLowerCase());
  const content = template?.content ?? contentOrTemplate;
  if (!content) throw new Error("Provide a saved template name or message text.");

  const campaigns = [];
  const uniqueRoleIds = [...new Set(roleIds)];
  const existingRecent = await DmCampaign.countDocuments({
    guildId: message.guild!.id,
    createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) }
  });
  if (existingRecent + uniqueRoleIds.length > 3) throw new Error("This server has reached the limit of 3 DM campaigns in 24 hours.");
  for (const roleId of uniqueRoleIds) {
    campaigns.push(await createCampaign({
      guildId: message.guild!.id,
      roleId,
      content,
      createdBy: message.author.id
    }));
  }
  await message.reply(`Queued ${campaigns.length} rate-limited campaign${campaigns.length === 1 ? "" : "s"} (max 100 cached members per campaign). ID${campaigns.length === 1 ? "" : "s"}: ${campaigns.map((campaign) => `\`${campaign.id}\``).join(", ")}.`);
  return true;
}
