import mongoose, { type InferSchemaType, type Model } from "mongoose";

const { model, models, Schema } = mongoose;

const dmCampaignSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  roleId: { type: String, required: true },
  content: { type: String, required: true, maxlength: 2000 },
  status: { type: String, enum: ["scheduled", "sending", "completed", "cancelled", "failed"], default: "scheduled", index: true },
  scheduledAt: { type: Date, required: true, index: true },
  createdBy: { type: String, required: true },
  attemptedCount: { type: Number, default: 0 },
  recipientCount: { type: Number, default: 0 },
  deliveredCount: { type: Number, default: 0 },
  failedCount: { type: Number, default: 0 },
  finishedAt: { type: Date, default: null }
}, { timestamps: true });

dmCampaignSchema.index({ status: 1, scheduledAt: 1 });
export type DmCampaignDocument = InferSchemaType<typeof dmCampaignSchema>;
const existingDmCampaign = models.DmCampaign as Model<DmCampaignDocument> | undefined;
export const DmCampaign: Model<DmCampaignDocument> = existingDmCampaign ?? model<DmCampaignDocument>("DmCampaign", dmCampaignSchema);
