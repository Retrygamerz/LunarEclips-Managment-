import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import { ChannelType, type Client } from "discord.js";
import { env } from "../config.js";
import { refreshManagedGuilds } from "./auth.js";
import { GuildConfig } from "../models/GuildConfig.js";
import { Infraction } from "../models/Infraction.js";
import { WhitelistRequest } from "../models/WhitelistRequest.js";
import { getGuildConfig, invalidateGuildConfig } from "../services/config.js";
import { publishTicketPanel } from "../services/tickets.js";
import { syncWhitelist } from "../services/infractions.js";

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
    minecraftStatus: z.boolean().optional()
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

export function createGuildRouter(client: Client) {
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
        { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
      ).lean();
      invalidateGuildConfig(req.params.guildId!);
      res.json({ config });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:guildId/resources", ...guildAdminMiddleware, async (req, res, next) => {
    try {
      const guild = await client.guilds.fetch(req.params.guildId!);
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
      const guild = await client.guilds.fetch(req.params.guildId!);
      await publishTicketPanel(guild);
      res.json({ message: "Ticket panel published." });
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
        await syncWhitelist(client, req.params.guildId!, request.minecraftUsername, true);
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
