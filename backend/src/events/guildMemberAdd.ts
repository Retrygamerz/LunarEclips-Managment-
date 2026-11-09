import { EmbedBuilder, type GuildMember, type TextChannel } from "discord.js";
import { getGuildConfig } from "../services/config.js";
import { interpolateWelcomeText } from "../services/welcomeFormatting.js";

export async function handleGuildMemberAdd(member: GuildMember) {
  const config = await getGuildConfig(member.guild.id);

  if (config.modules.autoRole) {
    for (const roleId of config.autoRole.roleIds) {
      try {
        const role = await member.guild.roles.fetch(roleId);
        if (!role) {
          console.error(`Auto-role ${roleId} is missing in guild ${member.guild.id}.`);
          continue;
        }
        await member.roles.add(role, "Configured automatic join role");
      } catch (error) {
        console.error(`Could not assign auto-role ${roleId} to member ${member.id}:`, error);
      }
    }
  }

  if (!config.modules.welcome || !config.welcome.channelId) return;
  const channel = await member.guild.channels.fetch(config.welcome.channelId);
  if (!channel?.isTextBased() || !("send" in channel)) {
    console.error(`Welcome channel ${config.welcome.channelId} is unavailable in guild ${member.guild.id}.`);
    return;
  }

  const embed = new EmbedBuilder()
    .setColor(0x57f287)
    .setTitle(interpolateWelcomeText(config.welcome.title, `<@${member.id}>`, member.guild.name, member.guild.memberCount).slice(0, 256))
    .setDescription(interpolateWelcomeText(config.welcome.description, `<@${member.id}>`, member.guild.name, member.guild.memberCount).slice(0, 4000))
    .setTimestamp();
  if (config.welcome.imageUrl) embed.setImage(config.welcome.imageUrl);
  await (channel as TextChannel).send({ embeds: [embed] });
}
