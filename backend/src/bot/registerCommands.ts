import { REST, Routes } from "discord.js";
import { env } from "../config.js";

export async function registerCommands() {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_CLIENT_ID) throw new Error("Discord bot token and client ID are required.");
  const rest = new REST({ version: "10" }).setToken(env.DISCORD_BOT_TOKEN);
  await rest.put(Routes.applicationCommands(env.DISCORD_CLIENT_ID), { body: [] });
  if (env.COMMAND_GUILD_ID) {
    await rest.put(Routes.applicationGuildCommands(env.DISCORD_CLIENT_ID, env.COMMAND_GUILD_ID), { body: [] });
  }
  console.info("Removed registered slash commands; LunarEclips Bot uses the ! prefix.");
}
