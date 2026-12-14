import { AttachmentBuilder, EmbedBuilder, type Client, type GuildMember, type TextChannel } from "discord.js";
import { DmCampaign } from "../models/DmCampaign.js";
import { DmDelivery } from "../models/DmDelivery.js";
import { getGuildConfig } from "./config.js";

const SEND_GAP_MS = 1_500;
const MAX_CAMPAIGN_RECIPIENTS = 100;
const MAX_GUILD_ROSTER_SCAN = 10_000;
let campaignWorkerActive = false;
let campaignTimer: NodeJS.Timeout | undefined;

function renderTemplate(content: string, member: GuildMember) {
  return content
    .replaceAll("{user.name}", member.user.username)
    .replaceAll("{user.display_name}", member.displayName)
    .replaceAll("{user.mention}", `<@${member.id}>`)
    .replaceAll("{user.id}", member.id)
    .replaceAll("{server.name}", member.guild.name)
    .replaceAll("{server.id}", member.guild.id)
    .replaceAll("{member_count}", String(member.guild.memberCount))
    .slice(0, 2000);
}

async function logCampaign(client: Client, guildId: string, title: string, text: string, files: AttachmentBuilder[] = []) {
  const config = await getGuildConfig(guildId);
  if (!config.broadcasts.logChannelId) return;
  const channel = await client.channels.fetch(config.broadcasts.logChannelId);
  if (!channel?.isTextBased() || !("send" in channel)) return;
  await (channel as TextChannel).send({
    embeds: [new EmbedBuilder().setColor(0x5865f2).setTitle(title).setDescription(text.slice(0, 4000)).setTimestamp()],
    ...(files.length ? { files } : {})
  });
}

async function fetchRoleRecipients(guildId: string, roleId: string, client: Client) {
  const guild = await client.guilds.fetch(guildId);
  if (guild.memberCount > MAX_GUILD_ROSTER_SCAN) {
    throw new Error(`DM campaigns are limited to servers with ${MAX_GUILD_ROSTER_SCAN.toLocaleString()} members or fewer.`);
  }
  const role = await guild.roles.fetch(roleId);
  if (!role) throw new Error(`Broadcast role ${roleId} no longer exists.`);
  const found = new Map<string, GuildMember>();
  let after: string | undefined;
  for (let pageNumber = 0; pageNumber < Math.ceil(guild.memberCount / 1000) + 1; pageNumber += 1) {
    const page = await guild.members.list({ limit: 1000, ...(after ? { after } : {}) });
    for (const member of page.values()) {
      if (member.roles.cache.has(roleId) && !member.user.bot) found.set(member.id, member);
    }
    const last = page.last();
    if (!last || page.size < 1000) break;
    after = last.id;
  }
  return [...found.values()].slice(0, MAX_CAMPAIGN_RECIPIENTS);
}

async function deliverCampaign(client: Client, campaignId: string) {
  const campaign = await DmCampaign.findOne({ _id: campaignId, status: "sending" });
  if (!campaign) return;
  const config = await getGuildConfig(campaign.guildId);
  if (!config.broadcasts.enabled) {
    campaign.status = "cancelled";
    campaign.finishedAt = new Date();
    await campaign.save();
    return;
  }

  const recipients = await fetchRoleRecipients(campaign.guildId, campaign.roleId, client);
  campaign.recipientCount = recipients.length;
  await campaign.save();

  for (const member of recipients) {
    const active = await DmCampaign.exists({ _id: campaignId, status: "sending" });
    if (!active) return;
    const currentConfig = await getGuildConfig(campaign.guildId);
    if (!currentConfig.modules.broadcasts || !currentConfig.broadcasts.enabled) {
      await DmCampaign.updateOne({ _id: campaignId, status: "sending" }, { $set: { status: "cancelled", finishedAt: new Date() } });
      return;
    }
    try {
      const dm = await member.createDM();
      const sent = await dm.send({
        content: renderTemplate(campaign.content, member),
        allowedMentions: { parse: [], users: [member.id] }
      });
      await DmDelivery.create({
        guildId: campaign.guildId,
        campaignId,
        userId: member.id,
        dmChannelId: dm.id,
        messageId: sent.id,
        status: "sent"
      });
      await DmCampaign.updateOne({ _id: campaignId }, { $inc: { attemptedCount: 1, deliveredCount: 1 } });
    } catch (error) {
      const reason = error instanceof Error ? error.message : "DM delivery failed";
      await DmDelivery.create({
        guildId: campaign.guildId,
        campaignId,
        userId: member.id,
        status: "failed",
        error: reason.slice(0, 300)
      });
      await DmCampaign.updateOne({ _id: campaignId }, { $inc: { attemptedCount: 1, failedCount: 1 } });
      console.error(`DM campaign ${campaignId} could not reach ${member.id}:`, error);
    }
    await new Promise((resolve) => setTimeout(resolve, SEND_GAP_MS));
  }

  const completed = await DmCampaign.findOneAndUpdate(
    { _id: campaignId, status: "sending" },
    { $set: { status: "completed", finishedAt: new Date() } },
    { returnDocument: "after" }
  );
  if (completed) {
    const failedDeliveries = await DmDelivery.find({ campaignId, status: "failed" }).select("userId error").lean();
    const failureReport = failedDeliveries.length
      ? [ "Failed DM deliveries", ...failedDeliveries.map((delivery) => `${delivery.userId}: ${delivery.error.replace(/[\r\n]/g, " ")}`) ].join("\r\n")
      : "";
    await logCampaign(
      client,
      completed.guildId,
      "DM campaign complete",
      `Campaign \`${completed.id}\` finished. Targeted: ${completed.recipientCount}; attempted: ${completed.attemptedCount}; delivered: ${completed.deliveredCount}; failed: ${completed.failedCount}.`,
      failureReport ? [new AttachmentBuilder(Buffer.from(failureReport), { name: `dm-failures-${completed.id}.txt` })] : []
    );
  }
}

export async function runScheduledCampaigns(client: Client) {
  if (campaignWorkerActive) return;
  campaignWorkerActive = true;
  try {
    while (true) {
      const campaign = await DmCampaign.findOneAndUpdate(
        { status: "scheduled", scheduledAt: { $lte: new Date() } },
        { $set: { status: "sending" } },
        { returnDocument: "after", sort: { scheduledAt: 1 } }
      );
      if (!campaign) break;
      try {
        await deliverCampaign(client, campaign.id);
      } catch (error) {
        await DmCampaign.updateOne(
          { _id: campaign.id, status: "sending" },
          { $set: { status: "failed", finishedAt: new Date() } }
        );
        console.error(`DM campaign ${campaign.id} failed:`, error);
        await logCampaign(client, campaign.guildId, "DM campaign failed", `Campaign \`${campaign.id}\` stopped: ${error instanceof Error ? error.message : "Unknown error"}`);
      }
    }
  } finally {
    campaignWorkerActive = false;
  }
}

export function startBroadcastScheduler(client: Client) {
  if (campaignTimer) return;
  campaignTimer = setInterval(() => {
    void runScheduledCampaigns(client).catch((error: unknown) => console.error("Scheduled DM campaign worker failed:", error));
  }, 15_000);
  void runScheduledCampaigns(client).catch((error: unknown) => console.error("Scheduled DM campaign worker failed:", error));
}

export async function createCampaign(input: {
  guildId: string; roleId: string; content: string; createdBy: string; scheduledAt?: Date;
}) {
  if (input.roleId === input.guildId) throw new Error("@everyone broadcast campaigns are not allowed.");
  if (input.content.length < 1 || input.content.length > 2000) throw new Error("Campaign message must be 1-2000 characters.");
  if (input.scheduledAt && input.scheduledAt.getTime() < Date.now() + 60_000) {
    throw new Error("Scheduled broadcasts must be at least one minute in the future.");
  }
  const recentCampaigns = await DmCampaign.countDocuments({
    guildId: input.guildId,
    createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) }
  });
  if (recentCampaigns >= 3) throw new Error("This server has reached the limit of 3 DM campaigns in 24 hours.");
  const scheduledAt = input.scheduledAt ?? new Date(Date.now() + 1_000);
  return DmCampaign.create({ ...input, scheduledAt, status: "scheduled" });
}

export async function cancelScheduledCampaign(guildId: string, campaignId: string) {
  const campaign = await DmCampaign.findOneAndUpdate(
    { _id: campaignId, guildId, status: "scheduled" },
    { $set: { status: "cancelled", finishedAt: new Date() } },
    { returnDocument: "after" }
  );
  if (!campaign) throw new Error("No scheduled campaign with that ID was found.");
  return campaign;
}

export async function purgeCampaignDms(
  client: Client,
  guildId: string,
  roleId: string,
  limit: number
) {
  const campaignIds = await DmCampaign.find({ guildId, roleId }).sort({ createdAt: -1 }).distinct("_id");
  const deliveries = await DmDelivery.find({
    guildId,
    campaignId: { $in: campaignIds.map(String) },
    status: "sent"
  }).sort({ createdAt: -1 }).limit(limit);
  const guild = await client.guilds.fetch(guildId);
  let deleted = 0;
  for (const delivery of deliveries) {
    const user = await client.users.fetch(delivery.userId);
    const member = await guild.members.fetch({ user: user.id, force: true }).catch((error: unknown) => {
      const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
      if (code === 10007) return null;
      throw error;
    });
    if (!member?.roles.cache.has(roleId) || !delivery.dmChannelId || !delivery.messageId) continue;
    const channel = await client.channels.fetch(delivery.dmChannelId);
    if (!channel?.isDMBased() || !("messages" in channel)) continue;
    const message = await channel.messages.fetch(delivery.messageId).catch((error: unknown) => {
      const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
      if (code === 10008) return null;
      throw error;
    });
    if (!message || message.author.id !== client.user?.id) continue;
    await message.delete();
    delivery.status = "deleted";
    await delivery.save();
    deleted += 1;
    await new Promise((resolve) => setTimeout(resolve, 750));
  }
  return deleted;
}
