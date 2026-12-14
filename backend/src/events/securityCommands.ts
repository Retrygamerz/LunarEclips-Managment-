import { EmbedBuilder, PermissionFlagsBits, type Message } from "discord.js";
import { getGuildConfig } from "../services/config.js";
import { parseMemberId } from "../services/prefixCommand.js";
import { SECURITY_SHIELDS } from "../services/security.js";

function requireManager(message: Message) {
  if (!message.member?.permissions.has(PermissionFlagsBits.ManageGuild)) {
    throw new Error("Manage Server permission is required.");
  }
}

export async function handleSecurityCommand(message: Message, name: string, args: string[]) {
  if (name !== "sec" && name !== "whitelist") return false;
  if (!message.guild) return true;
  const config = await getGuildConfig(message.guild.id);

  if (name === "sec") {
    requireManager(message);
    const subcommand = args[0]?.toLowerCase();
    if (!subcommand || subcommand === "status") {
      const state = SECURITY_SHIELDS.map((shield) => `• **${shield}**: ${config.security.shields.includes(shield) ? "on" : "off"}`).join("\n");
      await message.reply({
        embeds: [new EmbedBuilder()
          .setColor(config.security.enabled ? 0x57f287 : 0x747f8d)
          .setTitle(`Security shields ${config.security.enabled ? "enabled" : "disabled"}`)
          .setDescription(`${state}\n\nWhitelisted operators: ${config.security.whitelistUserIds.length}\nAudit channel: ${config.security.logChannelId ? `<#${config.security.logChannelId}>` : "not set"}\n\nUse \`!sec autoset\`, \`!sec enable|disable\`, and \`!sec toggle <shield>\`.`)]
      });
      return true;
    }
    if (subcommand === "autoset") {
      config.security.enabled = true;
      config.modules.security = true;
      config.security.shields = [...SECURITY_SHIELDS];
      await config.save();
      await message.reply("Security shields enabled. Unauthorized Administrator role grants, channel/role deletions, and mass mentions are contained; ban/kick/webhook/guild shields log audited events only.");
      return true;
    }
    if (subcommand === "enable" || subcommand === "disable") {
      config.security.enabled = subcommand === "enable";
      config.modules.security = config.security.enabled;
      await config.save();
      await message.reply(`Security shields ${config.security.enabled ? "enabled" : "disabled"}.`);
      return true;
    }
    if (subcommand === "toggle") {
      const shield = args[1]?.toLowerCase();
      if (!shield || !(SECURITY_SHIELDS as readonly string[]).includes(shield)) {
        throw new Error(`Choose a shield: ${SECURITY_SHIELDS.join(", ")}.`);
      }
      const enabled = config.security.shields.includes(shield);
      config.security.shields = enabled
        ? config.security.shields.filter((entry) => entry !== shield)
        : [...config.security.shields, shield];
      config.security.enabled = true;
      config.modules.security = true;
      await config.save();
      await message.reply(`${shield} shield ${enabled ? "disabled" : "enabled"}.`);
      return true;
    }
    throw new Error("Usage: `!sec [status|autoset|enable|disable|toggle <shield>]`.");
  }

  if (["add", "remove", "list"].includes(args[0]?.toLowerCase() ?? "")) {
    requireManager(message);
    const operation = args[0]!.toLowerCase();
    if (operation === "list") {
      await message.reply(config.security.whitelistUserIds.length
        ? `Security whitelist: ${config.security.whitelistUserIds.map((id) => `<@${id}>`).join(", ")}`
        : "The security whitelist is empty; the server owner is always trusted.");
      return true;
    }
    const userId = parseMemberId(args[1]);
    if (!userId) throw new Error(`Usage: \`!whitelist ${operation} @user\`.`);
    if (operation === "add") {
      config.security.whitelistUserIds = [...new Set([...config.security.whitelistUserIds, userId])];
    } else {
      config.security.whitelistUserIds = config.security.whitelistUserIds.filter((id) => id !== userId);
    }
    await config.save();
    await message.reply(`User <@${userId}> ${operation === "add" ? "added to" : "removed from"} the security whitelist.`);
    return true;
  }

  const username = args[0] ?? "";
  if (!config.minecraft.whitelistEnabled) throw new Error("Security whitelist uses `!whitelist add|remove|list`; Minecraft applications are currently disabled.");
  if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) throw new Error("Usage: `!whitelist <Java username>` or `!whitelist add|remove|list @user`.");
  const { WhitelistRequest } = await import("../models/WhitelistRequest.js");
  const existing = await WhitelistRequest.findOne({ guildId: message.guild.id, discordUserId: message.author.id, status: "pending" });
  if (existing) throw new Error("You already have a pending whitelist application.");
  const request = await WhitelistRequest.create({ guildId: message.guild.id, discordUserId: message.author.id, minecraftUsername: username });
  await message.reply(`Whitelist request submitted for **${username}** (request ${request.id}).`);
  return true;
}
