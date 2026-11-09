import mongoose, { type Model } from "mongoose";

const { model, models, Schema } = mongoose;

type TicketCategory = { id: string; label: string; emoji: string; description: string };
export type GuildConfigDocument = {
  guildId: string;
  modules: {
    moderation: boolean; automod: boolean; tickets: boolean;
    welcome: boolean; autoRole: boolean; minecraftStatus: boolean;
  };
  moderation: { modLogChannelId: string; messageLogChannelId: string };
  automod: {
    enabled: boolean; blockedPatterns: string[]; sensitivity: number; maxMessages: number;
    intervalSeconds: number; blockLinks: boolean; allowedDomains: string[];
  };
  tickets: {
    setupChannelId: string; categoryChannelId: string; staffRoleId: string; logChannelId: string;
    title: string; description: string; color: string; imageUrl: string; buttonLabel: string;
    buttonStyle: "Primary" | "Secondary" | "Success"; categories: TicketCategory[];
  };
  welcome: {
    channelId: string; title: string; description: string; imageUrl: string;
  };
  autoRole: { roleIds: string[] };
  minecraft: {
    host: string; displayHost: string; port: number; statusChannelId: string;
    statusMessageId: string; refreshIntervalSeconds: number; whitelistEnabled: boolean;
  };
};

const ticketCategorySchema = new Schema({
  id: { type: String, required: true },
  label: { type: String, required: true, maxlength: 80 },
  emoji: { type: String, default: "" },
  description: { type: String, default: "", maxlength: 100 }
}, { _id: false });

const guildConfigSchema = new Schema<GuildConfigDocument>({
  guildId: { type: String, required: true, unique: true, index: true },
  modules: {
    moderation: { type: Boolean, default: true },
    automod: { type: Boolean, default: true },
    tickets: { type: Boolean, default: true },
    welcome: { type: Boolean, default: false },
    autoRole: { type: Boolean, default: false },
    minecraftStatus: { type: Boolean, default: false }
  },
  moderation: {
    modLogChannelId: { type: String, default: "" },
    messageLogChannelId: { type: String, default: "" }
  },
  automod: {
    enabled: { type: Boolean, default: true },
    blockedPatterns: { type: [String], default: [] },
    sensitivity: { type: Number, min: 1, max: 5, default: 3 },
    maxMessages: { type: Number, min: 2, max: 10, default: 5 },
    intervalSeconds: { type: Number, min: 2, max: 30, default: 7 },
    blockLinks: { type: Boolean, default: false },
    allowedDomains: { type: [String], default: [] }
  },
  tickets: {
    setupChannelId: { type: String, default: "" },
    categoryChannelId: { type: String, default: "" },
    staffRoleId: { type: String, default: "" },
    logChannelId: { type: String, default: "" },
    title: { type: String, default: "Need a hand?", maxlength: 256 },
    description: { type: String, default: "Choose a category below to open a private support ticket.", maxlength: 4000 },
    color: { type: String, default: "#5865F2" },
    imageUrl: { type: String, default: "" },
    buttonLabel: { type: String, default: "Open a ticket", maxlength: 80 },
    buttonStyle: { type: String, enum: ["Primary", "Secondary", "Success"], default: "Primary" },
    categories: { type: [ticketCategorySchema], default: [
      { id: "general", label: "General Support", emoji: "💬", description: "Help with general questions" },
      { id: "report", label: "Player Report", emoji: "🛡️", description: "Report a player or incident" },
      { id: "appeal", label: "SMP Appeal", emoji: "📜", description: "Appeal a moderation action" }
    ] }
  },
  welcome: {
    channelId: { type: String, default: "" },
    title: { type: String, default: "Welcome to {server}!", maxlength: 256 },
    description: { type: String, default: "Welcome {user}! You are member #{memberCount}.", maxlength: 4000 },
    imageUrl: { type: String, default: "" }
  },
  autoRole: {
    roleIds: { type: [String], default: [] }
  },
  minecraft: {
    host: { type: String, default: "" },
    displayHost: { type: String, default: "" },
    port: { type: Number, default: 25565 },
    statusChannelId: { type: String, default: "" },
    statusMessageId: { type: String, default: "" },
    refreshIntervalSeconds: { type: Number, min: 15, max: 3600, default: 60 },
    whitelistEnabled: { type: Boolean, default: false }
  }
}, { timestamps: true, minimize: false });

const existingGuildConfig = models.GuildConfig as Model<GuildConfigDocument> | undefined;
export const GuildConfig: Model<GuildConfigDocument> = existingGuildConfig ?? model<GuildConfigDocument>("GuildConfig", guildConfigSchema);
