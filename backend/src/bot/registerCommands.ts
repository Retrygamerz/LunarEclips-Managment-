import { REST, Routes } from "discord.js";
import { env } from "../config.js";
import { commands } from "./commands.js";

export async function registerCommands() {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_CLIENT_ID) throw new Error("Discord bot token and client ID are required.");
  const rest = new REST({ version: "10" }).setToken(env.DISCORD_BOT_TOKEN);
  const route = env.COMMAND_GUILD_ID
    ? Routes.applicationGuildCommands(env.DISCORD_CLIENT_ID, env.COMMAND_GUILD_ID)
    : Routes.applicationCommands(env.DISCORD_CLIENT_ID);
  await rest.put(route, { body: commands });
  console.info(`Registered ${commands.length} slash commands${env.COMMAND_GUILD_ID ? ` for ${env.COMMAND_GUILD_ID}` : " globally"}.`);
}
