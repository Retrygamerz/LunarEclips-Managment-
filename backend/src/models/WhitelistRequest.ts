import mongoose, { type InferSchemaType, type Model } from "mongoose";

const { model, models, Schema } = mongoose;

const whitelistRequestSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  discordUserId: { type: String, required: true },
  minecraftUsername: { type: String, required: true, maxlength: 16 },
  status: { type: String, enum: ["pending", "approved", "denied"], default: "pending" },
  reviewedBy: { type: String, default: "" },
  reviewReason: { type: String, default: "" }
}, { timestamps: true });

whitelistRequestSchema.index(
  { guildId: 1, discordUserId: 1 },
  { unique: true, partialFilterExpression: { status: "pending" } }
);
type WhitelistRequestDocument = InferSchemaType<typeof whitelistRequestSchema>;
const existingWhitelistRequest = models.WhitelistRequest as Model<WhitelistRequestDocument> | undefined;
export const WhitelistRequest: Model<WhitelistRequestDocument> = existingWhitelistRequest ?? model<WhitelistRequestDocument>("WhitelistRequest", whitelistRequestSchema);
