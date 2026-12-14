import { Infraction } from "../models/Infraction.js";
import safeRegex from "safe-regex2";
import { getGuildConfig } from "../services/config.js";
import { sendAuditLog } from "../services/logging.js";
import { handleSecurityMessage } from "../services/security.js";
import { handlePrefixCommand } from "./prefixCommands.js";
import type { Client, Message } from "discord.js";

const recentMessages = new Map<string, number[]>();
const compiledPatterns = new Map<string, { signature: string; values: RegExp[] }>();
const LINK_PATTERN = /(?<![\w@])(?:https?:\/\/|www\.)?[a-z\d-]+(?:\.[a-z\d-]+)+(?:\/[^\s<]*)?/giu;

function isAllowedLink(link: string, allowedDomains: string[]) {
  try {
    const hostname = new URL(link.startsWith("http") ? link : `https://${link}`).hostname.toLowerCase();
    return allowedDomains.some((domain) => {
      const normalized = domain.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
      return hostname === normalized || hostname.endsWith(`.${normalized}`);
    });
  } catch {
    return false;
  }
}

function normalizedContent(content: string, sensitivity: number) {
  let normalized = content.normalize("NFKC").toLocaleLowerCase();
  if (sensitivity >= 2) normalized = normalized.normalize("NFD").replace(/\p{Diacritic}/gu, "");
  if (sensitivity >= 3) normalized = normalized.replace(/(.)\1{2,}/gu, "$1$1");
  return normalized.replace(/\s+/g, " ");
}

export async function handleMessageCreate(client: Client, message: Message) {
  if (!message.guild || message.author.bot) return;
  if (await handleSecurityMessage(message)) return;
  await handlePrefixCommand(client, message);
  const config = await getGuildConfig(message.guild.id);
  if (!config) return;
  if (config.moderation.messageLogChannelId && message.content) {
    try {
      await sendAuditLog(message.guild, "message", "Message created", [
        { name: "Author", value: `<@${message.author.id}> (${message.author.id})`, inline: true },
        { name: "Channel", value: `<#${message.channelId}>`, inline: true },
        { name: "Content", value: message.content.slice(0, 1000) || "(empty)" }
      ]);
    } catch (error) {
      console.error(`Message create logging failed for guild ${message.guild.id}:`, error);
    }
  }
  if (!config.modules.automod || !config.automod.enabled) return;

  const key = `${message.guild.id}:${message.author.id}`;
  const now = Date.now();
  const recent = (recentMessages.get(key) ?? []).filter((timestamp) => now - timestamp < config.automod.intervalSeconds * 1000);
  recent.push(now);
  if (recentMessages.size > 10_000) {
    for (const [userKey, timestamps] of recentMessages) {
      if (now - (timestamps.at(-1) ?? 0) > 30_000) recentMessages.delete(userKey);
    }
    while (recentMessages.size > 10_000) {
      const oldestKey = recentMessages.keys().next().value as string | undefined;
      if (!oldestKey) break;
      recentMessages.delete(oldestKey);
    }
  }
  recentMessages.set(key, recent);

  let violation = "";
  if (recent.length > config.automod.maxMessages) {
    violation = `Flooding (${recent.length} messages in ${config.automod.intervalSeconds}s)`;
  } else if (config.automod.blockLinks) {
    const links = message.content.match(LINK_PATTERN) ?? [];
    if (links.some((link) => !isAllowedLink(link, config.automod.allowedDomains))) violation = "Unauthorized link";
  }

  if (!violation && config.automod.blockedPatterns.length) {
    const sensitivity = config.automod.sensitivity;
    const content = normalizedContent(message.content, Math.min(sensitivity, 3));
    const variants = [content];
    if (sensitivity >= 4) variants.push(content.replace(/[\s\W_]+/g, ""));
    if (sensitivity >= 5) variants.push(variants[1]!.replace(/[013457]/g, (digit) => ({ "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t" })[digit]!));
    const patterns = config.automod.blockedPatterns.slice(0, 50);
    const signature = JSON.stringify(patterns);
    let compiled = compiledPatterns.get(message.guild.id);
    if (!compiled || compiled.signature !== signature) {
      const values: RegExp[] = [];
      for (const pattern of patterns) {
        if (pattern.length > 200 || !safeRegex(pattern, { limit: 15 })) {
          console.error(`Skipped unsafe or oversized AutoMod regex for guild ${message.guild.id}.`);
          continue;
        }
        try {
          values.push(new RegExp(pattern, "iu"));
        } catch (error) {
          console.error(`Invalid AutoMod regex configured for guild ${message.guild.id}:`, error);
        }
      }
      compiled = { signature, values };
      compiledPatterns.set(message.guild.id, compiled);
    }
    for (const pattern of compiled.values) {
      if (variants.some((variant) => pattern.test(variant))) {
        violation = "Blocked word or phrase";
        break;
      }
    }
  }
  if (!violation) return;

  await message.delete();
  await Infraction.create({
    guildId: message.guild.id,
    userId: message.author.id,
    moderatorId: client.user?.id ?? "automod",
    type: "automod",
    reason: violation,
    metadata: { channelId: message.channelId, content: message.content.slice(0, 1000) }
  });
  await sendAuditLog(message.guild, "moderation", "AutoMod action", [
    { name: "User", value: `<@${message.author.id}> (${message.author.id})`, inline: true },
    { name: "Channel", value: `<#${message.channelId}>`, inline: true },
    { name: "Reason", value: violation },
    { name: "Message", value: message.content.slice(0, 1000) || "(empty)" }
  ]);
}
