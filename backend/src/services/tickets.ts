import {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder,
  PermissionFlagsBits, type Guild, type GuildTextBasedChannel, type TextChannel
} from "discord.js";
import type { Message } from "discord.js";
import { getGuildConfig } from "./config.js";
import { Ticket } from "../models/Ticket.js";

const buttonStyles: Record<string, ButtonStyle> = {
  Primary: ButtonStyle.Primary,
  Secondary: ButtonStyle.Secondary,
  Success: ButtonStyle.Success
};

export async function publishTicketPanel(guild: Guild) {
  const config = await getGuildConfig(guild.id);
  if (!config || !config.tickets.setupChannelId) throw new Error("Choose a ticket panel channel in the dashboard first.");
  if (!config.modules.tickets) throw new Error("The ticket module is disabled.");
  const channel = await guild.channels.fetch(config.tickets.setupChannelId);
  if (!channel?.isTextBased() || !("send" in channel)) throw new Error("The configured ticket panel channel is unavailable.");
  const embed = new EmbedBuilder()
    .setTitle(config.tickets.title)
    .setDescription(config.tickets.description)
    .setColor(config.tickets.color as `#${string}`)
    .setTimestamp();
  if (config.tickets.imageUrl) embed.setImage(config.tickets.imageUrl);
  const categories = config.tickets.categories.slice(0, 25);
  if (!categories.length) throw new Error("Add at least one ticket category in the dashboard.");
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId("ticket:open").setLabel(config.tickets.buttonLabel).setStyle(buttonStyles[config.tickets.buttonStyle] ?? ButtonStyle.Primary)
  );
  await (channel as GuildTextBasedChannel).send({ embeds: [embed], components: [row] });
}

export async function createTicket(guild: Guild, openerId: string, categoryId: string) {
  const config = await getGuildConfig(guild.id);
  if (!config?.modules.tickets) throw new Error("Tickets are currently disabled.");
  const category = config.tickets.categories.find((entry) => entry.id === categoryId);
  if (!category) throw new Error("That ticket category is no longer available.");
  const existing = await Ticket.findOne({ guildId: guild.id, openerId, status: "open" });
  if (existing) {
    const activeChannel = await guild.channels.fetch(existing.channelId).catch((error: unknown) => {
      const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
      if (code === 10003) return null;
      throw error;
    });
    if (activeChannel) throw new Error(`You already have an open ticket: <#${existing.channelId}>`);
    existing.status = "closed";
    await existing.save();
  }

  const user = await guild.client.users.fetch(openerId);
  const botMember = guild.members.me ?? await guild.members.fetchMe();
  const permissions = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: openerId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] },
    { id: botMember.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels] }
  ];
  if (config.tickets.staffRoleId) {
    permissions.push({
      id: config.tickets.staffRoleId,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages]
    });
  }
  const channel = await guild.channels.create({
    name: `ticket-${user.username.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 18) || "user"}`,
    type: ChannelType.GuildText,
    parent: config.tickets.categoryChannelId || undefined,
    topic: `Ticket for ${user.tag} | ${category.label}`,
    permissionOverwrites: permissions
  });
  let ticketSaved = false;
  try {
    await Ticket.create({ guildId: guild.id, channelId: channel.id, openerId, categoryId });
    ticketSaved = true;
    const embed = new EmbedBuilder()
      .setColor(config.tickets.color as `#${string}`)
      .setTitle(category.label)
      .setDescription(`${category.description || "A staff member will be with you shortly."}\n\nPlease describe your request in detail.`)
      .addFields({ name: "Opened by", value: `<@${openerId}>`, inline: true }, { name: "Status", value: "Open", inline: true })
      .setTimestamp();
    const actions = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("ticket:claim").setLabel("Claim").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("ticket:transcript").setLabel("Transcript").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("ticket:close").setLabel("Close").setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId("ticket:delete").setLabel("Delete").setStyle(ButtonStyle.Danger)
    );
    await channel.send({ content: `<@${openerId}>`, embeds: [embed], components: [actions] });
  } catch (error) {
    if (ticketSaved) {
      try {
        await Ticket.deleteOne({ channelId: channel.id });
      } catch (cleanupError) {
        console.error(`Could not clean up incomplete ticket record ${channel.id}:`, cleanupError);
      }
    }
    try {
      await channel.delete("Ticket setup failed");
    } catch (cleanupError) {
      console.error(`Could not clean up incomplete ticket channel ${channel.id}:`, cleanupError);
    }
    throw error;
  }
  try {
    await logTicket(guild, "Ticket opened", `<#${channel.id}> opened by <@${openerId}> — ${category.label}`, 0x57f287);
  } catch (error) {
    console.error(`Ticket-open log failed for channel ${channel.id}:`, error);
  }
  return channel;
}

export async function logTicket(guild: Guild, title: string, description: string, color: number) {
  const config = await getGuildConfig(guild.id);
  if (!config?.tickets.logChannelId) return;
  try {
    const channel = await guild.channels.fetch(config.tickets.logChannelId);
    if (!channel?.isTextBased() || !("send" in channel)) return;
    await (channel as TextChannel).send({
      embeds: [new EmbedBuilder().setColor(color).setTitle(title).setDescription(description).setTimestamp()]
    });
  } catch (error) {
    console.error(`Ticket audit log failed for guild ${guild.id}:`, error);
  }
}

async function getTranscript(channel: TextChannel) {
  const messages: Message[] = [];
  let before: string | undefined;
  const maximumMessages = 1000;
  while (messages.length < maximumMessages) {
    const batch = await channel.messages.fetch({ limit: Math.min(100, maximumMessages - messages.length), ...(before ? { before } : {}) });
    if (!batch.size) break;
    messages.push(...batch.values());
    before = batch.last()?.id;
    if (!before || batch.size < 100) break;
  }
  const transcript = messages.reverse().map((message) => ({
    id: message.id,
    author: { id: message.author.id, username: message.author.tag },
    timestamp: message.createdAt.toISOString(),
    content: message.content.slice(0, 1000),
    attachments: [...message.attachments.values()].map(({ name, url }) => ({ name, url }))
  }));
  const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  })[character]!);
  const truncated = messages.length >= maximumMessages;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Transcript — ${escapeHtml(channel.name)}</title><style>body{font:15px system-ui,sans-serif;background:#313338;color:#dbdee1;max-width:900px;margin:32px auto;padding:0 20px}.message{border-bottom:1px solid #444;padding:14px 0}.author{font-weight:700;color:#fff}.time{font-size:12px;color:#949ba4;margin-left:8px}.content{white-space:pre-wrap;overflow-wrap:anywhere;margin:6px 0}.attachments a{color:#00a8fc;margin-right:12px}</style></head><body><h1>Transcript — ${escapeHtml(channel.name)}</h1>${truncated ? "<p>Showing the most recent 1,000 messages.</p>" : ""}${transcript.map((message) => `<article class="message"><span class="author">${escapeHtml(message.author.username)}</span><time class="time">${escapeHtml(message.timestamp)}</time><p class="content">${escapeHtml(message.content)}</p><div class="attachments">${message.attachments.map((file) => `<a href="${escapeHtml(file.url)}">${escapeHtml(file.name)}</a>`).join("")}</div></article>`).join("")}</body></html>`;
  return {
    json: Buffer.from(JSON.stringify({ truncated, messages: transcript }, null, 2), "utf8"),
    html: Buffer.from(html, "utf8")
  };
}

export async function sendTicketTranscript(channel: TextChannel) {
  const transcript = await getTranscript(channel);
  const json = new AttachmentBuilder(transcript.json, { name: `${channel.name}-transcript.json` });
  const html = new AttachmentBuilder(transcript.html, { name: `${channel.name}-transcript.html` });
  const config = await getGuildConfig(channel.guildId);
  if (config?.tickets.logChannelId) {
    try {
      const log = await channel.guild.channels.fetch(config.tickets.logChannelId);
      if (log?.isTextBased() && "send" in log) {
        await (log as TextChannel).send({
          content: `Transcript for #${channel.name}`,
          files: [
            new AttachmentBuilder(transcript.json, { name: `${channel.name}-transcript.json` }),
            new AttachmentBuilder(transcript.html, { name: `${channel.name}-transcript.html` })
          ]
        });
      }
    } catch (error) {
      console.error(`Ticket transcript logging failed for channel ${channel.id}:`, error);
    }
  }
  return [
    new AttachmentBuilder(transcript.json, { name: `${channel.name}-transcript.json` }),
    new AttachmentBuilder(transcript.html, { name: `${channel.name}-transcript.html` })
  ] as const;
}

export async function closeTicket(channel: TextChannel, actorId: string) {
  const ticket = await Ticket.findOne({ channelId: channel.id, status: "open" });
  if (!ticket) throw new Error("This ticket is already closed or is not registered.");
  ticket.status = "closed";
  await ticket.save();
  await channel.permissionOverwrites.edit(ticket.openerId, { SendMessages: false });
  await channel.setName(`closed-${channel.name}`.slice(0, 100));
  await channel.send({ embeds: [new EmbedBuilder().setColor(0xed4245).setDescription(`Ticket closed by <@${actorId}>.`).setTimestamp()] });
  await logTicket(channel.guild, "Ticket closed", `#${channel.name} closed by <@${actorId}>.`, 0xed4245);
}

export async function deleteTicket(channel: TextChannel) {
  const ticket = await Ticket.findOne({ channelId: channel.id });
  if (!ticket) throw new Error("This channel is not a registered ticket.");
  ticket.status = "closed";
  await ticket.save();
  await logTicket(channel.guild, "Ticket deleted", `#${channel.name} deleted.`, 0xed4245);
  await channel.delete("Ticket deleted");
}

export function isTicketStaff(memberPermissions: Readonly<{ has: (permission: bigint) => boolean }>) {
  return memberPermissions.has(PermissionFlagsBits.ManageChannels) || memberPermissions.has(PermissionFlagsBits.ManageGuild);
}
