import mongoose from "mongoose";
import { env } from "./config.js";
import { createApp } from "./api/app.js";
import { createBotClient } from "./bot/client.js";

async function main() {
  await mongoose.connect(env.MONGODB_URI, {
    serverSelectionTimeoutMS: 10_000,
    maxPoolSize: 20
  });
  console.info("Connected to MongoDB.");
  const client = createBotClient();
  const app = createApp(client);
  const server = app.listen(env.PORT, () => console.info(`REST API listening on port ${env.PORT}.`));
  console.info("Connecting Discord bot to gateway.");
  try {
    const response = await fetch("https://discord.com/api/v10/gateway/bot", {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
      signal: AbortSignal.timeout(10_000)
    });
    console.info(`Discord API token check returned HTTP ${response.status}.`);
  } catch (error) {
    console.error("Discord API connectivity check failed:", error);
  }
  await client.login(env.DISCORD_BOT_TOKEN);

  const shutdown = async (signal: string) => {
    console.info(`${signal} received; shutting down.`);
    server.close();
    client.destroy();
    await mongoose.disconnect();
    process.exit(0);
  };
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch(async (error: unknown) => {
  console.error("Backend startup failed:", error);
  await mongoose.disconnect();
  process.exitCode = 1;
});
