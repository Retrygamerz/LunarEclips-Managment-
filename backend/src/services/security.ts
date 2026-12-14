import {
  AuditLogEvent, ChannelType, EmbedBuilder, PermissionFlagsBits,
  type Guild, type GuildAuditLogsEntry, type GuildBasedChannel, type NonThreadGuildBasedChannel, type Role
} from "discord.js";
import { getGuildConfig } from "./config.js";

export const SECURITY_SHIELDS = ["bot", "ban", "kick", "channel", "role", "webhook", "guild", "ping"] as const;
export type SecurityShield = typeof SECURITY_SHIELDS[number];

export function isNewAdministratorGrant(newPermissions: unknown, previousPermissions: unknown) {
  if (typeof newPermissions !== "string" || !/^\d+$/.test(newPermissions)
    || typeof previousPermissions !== "string" || !/^\d+$/.test(previousPermissions)) return false;
  const administrator = PermissionFlagsBits.Administrator;
  return (BigInt(newPermissions) & administrator) === administrator
    && (BigInt(previousPermissions) & administrator) !== administrator;
}

export function isSecurityWhitelisted(guild: Guild, userId: string, whitelistUserIds: string[]) {
  return userId === guild.ownerId || userId === guild.client.user?.id || whitelistUserIds.includes(userId);
}

async function writeSecurityLog(guild: Guild, title: string, description: string, color = 0xed4245) {
  const config = await getGuildConfig(guild.id);
  const channelId = config.security.logChannelId;
  if (!channelId) return;
  const channel = await guild.channels.fetch(channelId);
  if (!channel?.isTextBased() || !("send" in channel)) return;
  await channel.send({
    embeds: [new EmbedBuilder().setColor(color).setTitle(title).setDescription(description.slice(0, 4000)).setTimestamp()]
  });
}

async function recentExecutor(guild: Guild, type: AuditLogEvent, targetId: string) {
  const logs = await guild.fetchAuditLogs({ type, limit: 6 });
  const entry = logs.entries.find((candidate) =>
    candidate.target && "id" in candidate.target && candidate.target.id === targetId
      && Date.now() - candidate.createdTimestamp < 15_000
  );
  return entry?.executor ?? null;
}

function overwritePayload(channel: NonThreadGuildBasedChannel) {
  return channel.permissionOverwrites.cache.map((overwrite) => ({
    id: overwrite.id,
    type: overwrite.type,
    allow: overwrite.allow,
    deny: overwrite.deny
  }));
}

async function restoreDeletedRole(role: Role) {
  const recreated = await role.guild.roles.create({
    name: role.name,
    color: role.color,
    hoist: role.hoist,
    mentionable: role.mentionable,
    permissions: role.permissions,
    reason: "LunarEclips security shield: restore role deleted by an unauthorized operator"
  });
  if (role.position > 1) await recreated.setPosition(role.position);
  return recreated;
}

async function restoreDeletedChannel(channel: NonThreadGuildBasedChannel) {
  const overwrites = overwritePayload(channel);
  const reason = "LunarEclips security shield: restore channel deleted by an unauthorized operator";
  if (channel.type === ChannelType.GuildCategory) {
    return channel.guild.channels.create({ name: channel.name, type: ChannelType.GuildCategory, permissionOverwrites: overwrites, reason });
  }
  if (channel.type === ChannelType.GuildText) {
    return channel.guild.channels.create({
      name: channel.name,
      type: ChannelType.GuildText,
      permissionOverwrites: overwrites,
      parent: channel.parentId ?? undefined,
      topic: channel.topic ?? undefined,
      nsfw: channel.nsfw,
      rateLimitPerUser: channel.rateLimitPerUser ?? undefined,
      reason
    });
  }
  if (channel.type === ChannelType.GuildAnnouncement) {
    return channel.guild.channels.create({
      name: channel.name,
      type: ChannelType.GuildAnnouncement,
      permissionOverwrites: overwrites,
      parent: channel.parentId ?? undefined,
      topic: channel.topic ?? undefined,
      nsfw: channel.nsfw,
      rateLimitPerUser: channel.rateLimitPerUser ?? undefined,
      reason
    });
  }
  if (channel.type === ChannelType.GuildVoice || channel.type === ChannelType.GuildStageVoice) {
    return channel.guild.channels.create({
      name: channel.name,
      type: channel.type,
      permissionOverwrites: overwrites,
      parent: channel.parentId ?? undefined,
      bitrate: channel.bitrate,
      userLimit: channel.userLimit,
      reason
    });
  }
  throw new Error(`Automatic restore is not supported for channel type ${channel.type}.`);
}

async function handleDeletion(
  guild: Guild,
  targetId: string,
  shield: "channel" | "role",
  auditType: AuditLogEvent,
  restore: () => Promise<{ id: string; name: string }>
) {
  const config = await getGuildConfig(guild.id);
  if (!config.security.enabled || !config.security.shields.includes(shield)) return;
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  const executor = await recentExecutor(guild, auditType, targetId);
  if (!executor) {
    await writeSecurityLog(guild, "Security action could not be attributed", `Could not identify who deleted ${shield} \`${targetId}\`; no automatic restore was attempted.`, 0xfaa61a);
    return;
  }
  if (isSecurityWhitelisted(guild, executor.id, config.security.whitelistUserIds)) return;

  let restored: { id: string; name: string };
  try {
    restored = await restore();
  } catch (error) {
    await writeSecurityLog(
      guild,
      `${shield === "channel" ? "Channel" : "Role"} restore failed`,
      `Deleted by <@${executor.id}>. Restore failed: ${error instanceof Error ? error.message : "Unknown error"}.`
    );
    throw error;
  }
  await writeSecurityLog(
    guild,
    `${shield === "channel" ? "Channel" : "Role"} deletion contained`,
    `Deleted by <@${executor.id}>. Restored **${restored.name}** (\`${restored.id}\`).`
  );
}

export async function handleProtectedRoleDelete(role: Role) {
  await handleDeletion(
    role.guild,
    role.id,
    "role",
    AuditLogEvent.RoleDelete,
    () => restoreDeletedRole(role)
  );
}

export async function handleProtectedChannelDelete(channel: NonThreadGuildBasedChannel) {
  await handleDeletion(
    channel.guild,
    channel.id,
    "channel",
    AuditLogEvent.ChannelDelete,
    () => restoreDeletedChannel(channel)
  );
}

export async function handleSecurityAuditEntry(entry: GuildAuditLogsEntry, guild: Guild) {
  const config = await getGuildConfig(guild.id);
  if (!config.security.enabled || !entry.executor) return;
  const shieldByAction = new Map<AuditLogEvent, SecurityShield>([
    [AuditLogEvent.BotAdd, "bot"],
    [AuditLogEvent.MemberBanAdd, "ban"],
    [AuditLogEvent.MemberKick, "kick"],
    [AuditLogEvent.MemberRoleUpdate, "role"],
    [AuditLogEvent.RoleCreate, "role"],
    [AuditLogEvent.RoleUpdate, "role"],
    [AuditLogEvent.WebhookCreate, "webhook"],
    [AuditLogEvent.WebhookUpdate, "webhook"],
    [AuditLogEvent.WebhookDelete, "webhook"],
    [AuditLogEvent.GuildUpdate, "guild"]
  ]);
  const shield = shieldByAction.get(entry.action);
  if (!shield || !config.security.shields.includes(shield)
    || isSecurityWhitelisted(guild, entry.executor.id, config.security.whitelistUserIds)) return;
  if (shield === "role") {
    if (entry.action === AuditLogEvent.MemberRoleUpdate) {
      const additions = entry.changes.find((change) => change.key === "$add");
      const addedRoles = additions?.new;
      if (Array.isArray(addedRoles) && entry.targetId) {
        const administratorRoleIds: string[] = [];
        for (const addedRole of addedRoles) {
          const role = await guild.roles.fetch(addedRole.id);
          if (role?.permissions.has(PermissionFlagsBits.Administrator)) administratorRoleIds.push(role.id);
        }
        if (administratorRoleIds.length) {
          const member = await guild.members.fetch(entry.targetId).catch((error: unknown) => {
            const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
            if (code === 10007) return null;
            throw error;
          });
          if (member?.manageable) {
            await member.roles.remove(administratorRoleIds, "LunarEclips security shield: revoke unauthorized Administrator grant");
            await writeSecurityLog(
              guild,
              "Unauthorized Administrator grant revoked",
              `Actor: <@${entry.executor.id}>. Removed unexpected Administrator role(s) from <@${member.id}>.`
            );
            return;
          }
        }
      }
    } else if (entry.action === AuditLogEvent.RoleCreate || entry.action === AuditLogEvent.RoleUpdate) {
      if (entry.targetId) {
        const role = await guild.roles.fetch(entry.targetId);
        const permissionChange = entry.changes.find((change) => change.key === "permissions");
        const grantsAdministrator = entry.action === AuditLogEvent.RoleCreate
          ? Boolean(role?.permissions.has(PermissionFlagsBits.Administrator))
          : isNewAdministratorGrant(permissionChange?.new, permissionChange?.old);
        if (role && grantsAdministrator) {
          if (entry.action === AuditLogEvent.RoleCreate) {
            await role.delete("LunarEclips security shield: remove unauthorized Administrator role");
          } else {
            const previousPermissions = permissionChange?.old;
            if (typeof previousPermissions === "string") {
              await role.setPermissions(BigInt(previousPermissions), "LunarEclips security shield: roll back unauthorized Administrator permission change");
            } else {
              await role.setPermissions(role.permissions.remove(PermissionFlagsBits.Administrator), "LunarEclips security shield: remove unauthorized Administrator permission");
            }
          }
          await writeSecurityLog(guild, "Unauthorized Administrator role change rolled back", `Actor: <@${entry.executor.id}>. Removed Administrator access from **${role.name}** (\`${role.id}\`).`);
          return;
        }
      }
    }
  }
  const target = entry.target && "id" in entry.target ? ` against \`${entry.target.id}\`` : "";
  await writeSecurityLog(
    guild,
    `Untrusted ${shield} action detected`,
    `Actor: <@${entry.executor.id}> (${entry.executor.id})\nAction: \`${entry.action}\`${target}\nThe event was recorded; no automatic ban or permission removal was performed.`
  );
}

export async function handleSecurityMessage(message: import("discord.js").Message) {
  if (!message.guild || message.author.bot || !message.mentions.everyone) return false;
  const config = await getGuildConfig(message.guild.id);
  if (!config.security.enabled || !config.security.shields.includes("ping")) return false;
  if (isSecurityWhitelisted(message.guild, message.author.id, config.security.whitelistUserIds)) return false;
  const member = message.member;
  if (member?.permissions.has(PermissionFlagsBits.MentionEveryone)) return false;
  await message.delete();
  await writeSecurityLog(message.guild, "Unauthorized mass mention blocked", `Removed an @everyone/@here mention from <@${message.author.id}> in <#${message.channelId}>.`);
  return true;
}
