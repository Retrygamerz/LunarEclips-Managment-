import mongoose from "mongoose";
import { createBotClient } from "./bot/client.js";
import { env } from "./config.js";
import { createApp } from "./api/app.js";

const INITIAL_RETRY_DELAY_MS = 5_000;
const MAX_RETRY_DELAY_MS = 5 * 60_000;

function describeConnectionError(error: unknown) {
  if (!(error instanceof Error)) return String(error);
  const status = "status" in error ? ` HTTP ${String(error.status)}` : "";
  const code = "code" in error ? ` code=${String(error.code)}` : "";
  const retryAfter = "retryAfter" in error && typeof error.retryAfter === "number"
    ? ` retryAfter=${error.retryAfter}ms`
    : "";
  return `${error.name}: ${error.message}${status}${code}${retryAfter}`;
}

function getRetryAfterMs(error: unknown) {
  if (typeof error !== "object" || error === null || !("retryAfter" in error)) return 0;
  const value = error.retryAfter;
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : 0;
}

function wait(milliseconds: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
}

async function main() {
  await mongoose.connect(env.MONGODB_URI, {
    serverSelectionTimeoutMS: 10_000,
    maxPoolSize: 20
  });
  console.info("Connected to MongoDB.");
  let client = createBotClient("discord-attempt-1");
  const app = createApp(() => client);
  const server = app.listen(env.PORT, () => console.info(`REST API listening on port ${env.PORT}.`));
  let stopping = false;
  let attemptNumber = 0;
  let retryDelayMs = INITIAL_RETRY_DELAY_MS;

  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.info(`${signal} received; shutting down.`);
    server.close();
    try {
      await client.destroy();
    } catch (error) {
      console.error("Discord client shutdown failed:", error);
    }
    await mongoose.disconnect();
    process.exit(0);
  };
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));

  const connectDiscordWithRetry = async () => {
    while (!stopping) {
      attemptNumber += 1;
      const attemptId = `discord-attempt-${attemptNumber}`;
      if (attemptNumber > 1) client = createBotClient(attemptId);
      console.info(`[${attemptId}] Trying to connect to Discord.`);

      try {
        await client.login(env.DISCORD_BOT_TOKEN);
        console.info(`[${attemptId}] Discord login succeeded.`);
        return;
      } catch (error) {
        console.error(`[${attemptId}] Discord connection failed: ${describeConnectionError(error)}`);
        if (stopping) return;

        const delayMs = Math.max(retryDelayMs, getRetryAfterMs(error));
        console.info(`[${attemptId}] Retrying in ${delayMs}ms.`);
        await wait(delayMs);
        retryDelayMs = Math.min(retryDelayMs * 2, MAX_RETRY_DELAY_MS);
      }
    }
  };

  void connectDiscordWithRetry().catch((error: unknown) => {
    console.error("Discord connection retry loop stopped unexpectedly:", error);
  });
}

main().catch(async (error: unknown) => {
  console.error("Backend startup failed:", error);
  await mongoose.disconnect();
  process.exitCode = 1;
});
