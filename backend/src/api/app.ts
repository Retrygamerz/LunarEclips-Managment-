import cors from "cors";
import express from "express";
import { createRequire } from "node:module";
import type { SessionOptions } from "express-session";
import MongoStore from "connect-mongo";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import mongoose from "mongoose";
import type { Client } from "discord.js";
import { env } from "../config.js";
import authRouter, { apiRouter as authApiRouter } from "./auth.js";
import { createGuildRouter } from "./routes.js";

const session = createRequire(import.meta.url)("express-session") as (options: SessionOptions) => express.RequestHandler;

export function createApp(getClient: () => Client) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", env.NODE_ENV === "production" ? 1 : false);
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(cors({
    origin: env.FRONTEND_URL,
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type"]
  }));
  app.use(express.json({ limit: "64kb" }));
  app.use(session({
    name: "smp.sid",
    secret: env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    store: MongoStore.create({ mongoUrl: env.MONGODB_URI, collectionName: "web_sessions", ttl: 60 * 60 * 24 * 7 }),
    cookie: {
      httpOnly: true,
      secure: env.NODE_ENV === "production",
      sameSite: env.NODE_ENV === "production" ? "none" : "lax",
      domain: env.COOKIE_DOMAIN || undefined,
      maxAge: 1000 * 60 * 60 * 24 * 7
    }
  }));

  const apiLimiter = rateLimit({
    windowMs: 60_000,
    limit: 120,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many requests. Please retry shortly." }
  });
  app.get("/health", (_req, res) => {
    const databaseConnected = mongoose.connection.readyState === 1;
    const discordConnected = getClient().isReady();
    res.status(databaseConnected ? 200 : 503).json({
      status: databaseConnected && discordConnected ? "ok" : "degraded",
      database: databaseConnected ? "connected" : "disconnected",
      discord: discordConnected ? "connected" : "disconnected"
    });
  });
  app.use("/auth", apiLimiter, authRouter);
  app.use("/api", apiLimiter);
  app.use("/api/auth", authApiRouter);
  app.use("/api/guilds", createGuildRouter(getClient));

  app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error("API request failed:", error);
    const discordCode = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
    if (discordCode === 50013 || discordCode === 50001) {
      res.status(403).json({ error: "The bot is missing a required Discord permission or channel access." });
      return;
    }
    if (discordCode === 10004) {
      res.status(404).json({
        error: "The bot is not in this Discord server or cannot access it. Invite the bot to the server, then refresh the dashboard."
      });
      return;
    }
    if (mongoose.connection.readyState !== 1) {
      res.status(503).json({ error: "The database is temporarily unavailable." });
      return;
    }
    res.status(500).json({ error: "The request could not be completed." });
  });
  return app;
}
