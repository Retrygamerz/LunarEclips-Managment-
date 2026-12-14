import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import { ChannelType, type Client } from "discord.js";
import { env } from "../config.js";
import { refreshManagedGuilds } from "./auth.js";
import { GuildConfig } from "../models/GuildConfig.js";
import { Infraction } from "../models/Infraction.js";
import { WhitelistRequest } from "../models/WhitelistRequest.js";
import { RecruitmentRecord } from "../models/RecruitmentRecord.js";
import { DmCampaign } from "../models/DmCampaign.js";
import { TeamSession } from "../models/TeamSession.js";
import { getGuildConfig, invalidateGuildConfig } from "../services/config.js";
import { publishTicketPanel } from "../services/tickets.js";
import { syncWhitelist } from "../services/infractions.js";
import { createCampaign, cancelScheduledCampaign } from "../services/broadcasts.js";
import { SECURITY_SHIELDS } from "../services/security.js";

const router = Router();
const idPattern = /^\d{17,20}$/;
const discordIdOrEmpty = z.union([z.literal(""), z.string().regex(idPattern)]);

const configPatchSchema = z.object({
  modules: z.object({
    moderation: z.boolean().optional(),
    automod: z.boolean().optional(),
    tickets: z.boolean().optional(),
    welcome: z.boolean().optional(),
    autoRole: z.boolean().optional(),
    minecraftStatus: z.boolean().optional(),
    security: z.boolean().optional(),
    recruitment: z.boolean().optional(),
    broadcasts: z.boolean().optional(),
    teamOps: z.boolean().optional()
  }).partial().optional(),
  moderation: z.object({
    modLogChannelId: discordIdOrEmpty.optional(),
    messageLogChannelId: discordIdOrEmpty.optional()
  }).partial().optional(),
  automod: z.object({
    enabled: z.boolean().optional(),
    blockedPatterns: z.array(z.string().max(200)).max(50).optional(),
    sensitivity: z.number().int().min(1).max(5).optional(),
    maxMessages: z.number().int().min(2).max(10).optional(),
    intervalSeconds: z.number().int().min(2).max(30).optional(),
    blockLinks: z.boolean().optional(),
    allowedDomains: z.array(z.string().max(253)).max(100).optional()
  }).partial().optional(),
  tickets: z.object({
    setupChannelId: discordIdOrEmpty.optional(),
    categoryChannelId: discordIdOrEmpty.optional(),
    staffRoleId: discordIdOrEmpty.optional(),
    logChannelId: discordIdOrEmpty.optional(),
    title: z.string().min(1).max(256).optional(),
    description: z.string().max(4000).optional(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    imageUrl: z.union([z.literal(""), z.string().url().refine((value) => value.startsWith("https://"), "Image URL must use HTTPS.")]).optional(),
    buttonLabel: z.string().min(1).max(80).optional(),
    buttonStyle: z.enum(["Primary", "Secondary", "Success"]).optional(),
    categories: z.array(z.object({
      id: z.string().regex(/^[a-z0-9_-]{1,30}$/),
      label: z.string().min(1).max(80),
      emoji: z.string().max(16).optional(),
      description: z.string().max(100).optional()
    })).min(1).max(5).optional()
  }).partial().optional(),
  welcome: z.object({
    channelId: discordIdOrEmpty.optional(),
    title: z.string().max(256).optional(),
    description: z.string().max(4000).optional(),
    imageUrl: z.union([z.literal(""), z.string().url().refine((value) => value.startsWith("https://"), "Image URL must use HTTPS.")]).optional()
  }).partial().optional(),
  autoRole: z.object({
    roleIds: z.array(z.string().regex(idPattern)).max(20)
      .refine((roleIds) => new Set(roleIds).size === roleIds.length, "Duplicate role IDs are not allowed.")
      .optional()
  }).partial().optional(),
  minecraft: z.object({
    host: z.string().max(253).optional(),
    displayHost: z.string().max(253).optional(),
    port: z.number().int().min(1).max(65535).optional(),
    statusChannelId: discordIdOrEmpty.optional(),
    refreshIntervalSeconds: z.number().int().min(15).max(3600).optional(),
    whitelistEnabled: z.boolean().optional()
  }).partial().optional(),
  security: z.object({
    enabled: z.boolean().optional(),
    logChannelId: discordIdOrEmpty.optional(),
    whitelistUserIds: z.array(z.string().regex(idPattern)).max(100).optional(),
    shields: z.array(z.enum(SECURITY_SHIELDS)).max(SECURITY_SHIELDS.length)
      .refine((shields) => new Set(shields).size === shields.length, "Duplicate security shields are not allowed.")
      .optional()
  }).partial().optional(),
  recruitment: z.object({
    teamRoleId: discordIdOrEmpty.optional(),
    recruiterRoleIds: z.array(z.string().regex(idPattern)).max(30).optional(),
    permissionRoleIds: z.array(z.string().regex(idPattern)).max(30).optional(),
    whitelistUserIds: z.array(z.string().regex(idPattern)).max(100).optional(),
    logChannelId: discordIdOrEmpty.optional(),
    welcomeTemplate: z.string().max(1000).optional(),
    tierRoles: z.array(z.object({ roleId: z.string().regex(idPattern), count: z.number().int().min(1).max(1000) })).max(30).optional()
  }).partial().optional(),
  broadcasts: z.object({
    enabled: z.boolean().optional(),
    logChannelId: discordIdOrEmpty.optional(),
    timezone: z.enum(["Asia/Kolkata", "UTC", "America/New_York", "Europe/London"]).optional(),
    templates: z.array(z.object({ name: z.string().regex(/^[a-z0-9_-]{1,40}$/), content: z.string().min(1).max(2000) })).max(20).optional()
  }).partial().optional(),
  teamOps: z.object({
    enabled: z.boolean().optional(),
    teamRoleId: discordIdOrEmpty.optional(),
    logChannelId: discordIdOrEmpty.optional(),
    attendanceLogChannelId: discordIdOrEmpty.optional(),
    pdChannelId: discordIdOrEmpty.optional(),
    warRoomCategoryId: discordIdOrEmpty.optional(),
    operatorWhitelistUserIds: z.array(z.string().regex(idPattern)).max(100).optional(),
    promotionRoleIds: z.array(z.string().regex(idPattern)).max(30).optional(),
    stickyRoleId: discordIdOrEmpty.optional(),
    pdBlacklistRoleIds: z.array(z.string().regex(idPattern)).max(100).optional(),
    protectedRoleIds: z.array(z.string().regex(idPattern)).max(100).optional(),
    warpTemplates: z.array(z.object({ name: z.string().regex(/^[a-z0-9_-]{1,40}$/), content: z.string().min(1).max(2000) })).max(30).optional(),
    priorityUserIds: z.array(z.string().regex(idPattern)).max(100).optional()
  }).partial().optional()
}).strict();

function requireLogin(req: Request, res: Response, next: NextFunction) {
  if (!req.session.discordUser) {
    res.status(401).json({ error: "Authentication required. Sign in with Discord again." });
    return;
  }
  next();
}

function requireFrontendOrigin(req: Request, res: Response, next: NextFunction) {
  const origin = req.get("origin");
  if (!origin || origin !== new URL(env.FRONTEND_URL).origin) {
    res.status(403).json({ error: "Request origin is not allowed." });
    return;
  }
  next();
}

async function requireGuildAdmin(req: Request, res: Response, next: NextFunction) {
  const guildId = req.params.guildId;
  if (!guildId || !idPattern.test(guildId)) {
    res.status(400).json({ error: "Invalid guild ID." });
    return;
  }
  try {
    if (!await refreshManagedGuilds(req)) {
      req.session.destroy(() => undefined);
      res.status(401).json({ error: "Your Discord session expired. Sign in again." });
      return;
    }
    const managed = req.session.managedGuilds?.some((guild) =>
      guild.id === guildId && (BigInt(guild.permissions) & 0x20n) === 0x20n
    );
    if (!managed) {
      res.status(403).json({ error: "Manage Server permission is required for this server." });
      return;
    }
    next();
  } catch (error) {
    next(error);
  }
}

function flatten(value: Record<string, unknown>, prefix = ""): Record<string, unknown> {
  return Object.entries(value).reduce<Record<string, unknown>>((accumulator, [key, entry]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (entry && typeof entry === "object" && !Array.isArray(entry)) Object.assign(accumulator, flatten(entry as Record<string, unknown>, path));
    else accumulator[path] = entry;
    return accumulator;
  }, {});
}

export function createGuildRouter(getClient: () => Client) {
  const guildAdminMiddleware = [requireLogin, requireFrontendOrigin, requireGuildAdmin] as const;

  router.get("/:guildId/config", ...guildAdminMiddleware, async (req, res, next) => {
    try {
      const config = await getGuildConfig(req.params.guildId!);
      res.json({ config });
    } catch (error) {
      next(error);
    }
  });

  router.put("/:guildId/config", ...guildAdminMiddleware, async (req, res, next) => {
    try {
      const parsed = configPatchSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid configuration.", details: parsed.error.flatten() });
        return;
      }
      const fields = flatten(parsed.data as Record<string, unknown>);
      if (!Object.keys(fields).length) {
        res.status(400).json({ error: "Provide at least one configuration field." });
        return;
      }
      const config = await GuildConfig.findOneAndUpdate(
        { guildId: req.params.guildId! },
        { $set: fields, $setOnInsert: { guildId: req.params.guildId! } },
        { upsert: true, returnDocument: "after", runValidators: true, setDefaultsOnInsert: true }
      ).lean();
      invalidateGuildConfig(req.params.guildId!);
      res.json({ config });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:guildId/resources", ...guildAdminMiddleware, async (req, res, next) => {
    try {
      const guild = await getClient().guilds.fetch(req.params.guildId!);
      const [channels, roles] = await Promise.all([
        guild.channels.fetch(),
        guild.roles.fetch()
      ]);
      res.json({
        channels: [...channels.values()].flatMap((channel) =>
          channel && [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildCategory].includes(channel.type)
            ? [{ id: channel.id, name: channel.name, type: channel.type }]
            : []
        ),
        roles: [...roles.values()].filter((role) => role.id !== guild.id && !role.managed)
          .map((role) => ({ id: role.id, name: role.name, color: role.hexColor }))
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/:guildId/tickets/publish", ...guildAdminMiddleware, async (req, res, next) => {
    try {
      const guild = await getClient().guilds.fetch(req.params.guildId!);
      await publishTicketPanel(guild);
      res.json({ message: "Ticket panel published." });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:guildId/clan-ops", ...guildAdminMiddleware, async (req, res, next) => {
    try {
      const guildId = req.params.guildId!;
      const [recruitment, campaigns, sessions] = await Promise.all([
        RecruitmentRecord.aggregate([
          { $match: { guildId, active: true } },
          { $group: { _id: "$recruiterId", count: { $sum: 1 } } },
          { $sort: { count: -1 } },
          { $limit: 10 }
        ]),
        DmCampaign.find({ guildId }).sort({ createdAt: -1 }).limit(20).lean(),
        TeamSession.find({ guildId }).sort({ startedAt: -1 }).limit(20).lean()
      ]);
      res.json({ recruitment, campaigns, sessions });
    } catch (error) {
      next(error);
    }
  });

  router.post("/:guildId/broadcasts", ...guildAdminMiddleware, async (req, res, next) => {
    try {
      const parsed = z.object({
        roleId: z.string().regex(idPattern),
        content: z.string().min(1).max(2000),
        scheduledAt: z.string().datetime({ offset: true }).optional()
      }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Provide a role ID, message, and optional timezone-aware ISO schedule." });
        return;
      }
      const guildId = req.params.guildId!;
      const guild = await getClient().guilds.fetch(guildId);
      const role = await guild.roles.fetch(parsed.data.roleId);
      if (!role || role.id === guild.id) {
        res.status(400).json({ error: "Choose an existing role other than @everyone." });
        return;
      }
      if (parsed.data.scheduledAt && Date.parse(parsed.data.scheduledAt) < Date.now() + 60_000) {
        res.status(400).json({ error: "Scheduled broadcasts must be at least one minute in the future." });
        return;
      }
      const recentCampaigns = await DmCampaign.countDocuments({
        guildId,
        createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) }
      });
      if (recentCampaigns >= 3) {
        res.status(429).json({ error: "This server has reached the limit of 3 DM campaigns in 24 hours." });
        return;
      }
      const campaign = await createCampaign({
        guildId,
        roleId: role.id,
        content: parsed.data.content,
        createdBy: req.session.discordUser!.id,
        ...(parsed.data.scheduledAt ? { scheduledAt: new Date(parsed.data.scheduledAt) } : {})
      });
      res.status(201).json({ campaign });
    } catch (error) {
      next(error);
    }
  });

  router.post("/:guildId/broadcasts/:campaignId/cancel", ...guildAdminMiddleware, async (req, res, next) => {
    try {
      const campaignId = req.params.campaignId;
      if (!campaignId || !/^[a-f\d]{24}$/i.test(campaignId)) {
        res.status(400).json({ error: "Invalid campaign ID." });
        return;
      }
      const campaign = await cancelScheduledCampaign(req.params.guildId!, campaignId);
      res.json({ campaign });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:guildId/infractions", ...guildAdminMiddleware, async (req, res, next) => {
    try {
      const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
      const infractions = await Infraction.find({ guildId: req.params.guildId! }).sort({ createdAt: -1 }).limit(limit).lean();
      res.json({ infractions });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:guildId/whitelist", ...guildAdminMiddleware, async (req, res, next) => {
    try {
      const requests = await WhitelistRequest.find({ guildId: req.params.guildId! }).sort({ createdAt: -1 }).limit(100).lean();
      res.json({ requests });
    } catch (error) {
      next(error);
    }
  });

  router.post("/:guildId/whitelist/:requestId/review", ...guildAdminMiddleware, async (req, res, next) => {
    try {
      const review = z.object({ status: z.enum(["approved", "denied"]), reason: z.string().max(1000).optional() }).safeParse(req.body);
      if (!review.success) {
        res.status(400).json({ error: "Provide a valid review status." });
        return;
      }
      const requestId = req.params.requestId;
      if (!requestId || !/^[a-f\d]{24}$/i.test(requestId)) {
        res.status(400).json({ error: "Invalid whitelist request ID." });
        return;
      }
      const request = await WhitelistRequest.findOne({ _id: requestId, guildId: req.params.guildId!, status: "pending" });
      if (!request) {
        res.status(404).json({ error: "Pending whitelist request not found." });
        return;
      }
      if (review.data.status === "approved") {
        await syncWhitelist(getClient(), req.params.guildId!, request.minecraftUsername, true);
      }
      request.status = review.data.status;
      request.reviewedBy = req.session.discordUser!.id;
      request.reviewReason = review.data.reason ?? "";
      await request.save();
      res.json({ request });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

export { requireFrontendOrigin, requireLogin };
