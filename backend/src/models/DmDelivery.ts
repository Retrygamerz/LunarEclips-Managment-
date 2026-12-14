import mongoose, { type InferSchemaType, type Model } from "mongoose";

const { model, models, Schema } = mongoose;

const dmDeliverySchema = new Schema({
  guildId: { type: String, required: true, index: true },
  campaignId: { type: String, required: true, index: true },
  userId: { type: String, required: true },
  dmChannelId: { type: String, default: "" },
  messageId: { type: String, default: "" },
  status: { type: String, enum: ["sent", "failed", "deleted"], required: true },
  error: { type: String, default: "", maxlength: 300 }
}, { timestamps: true });

dmDeliverySchema.index({ campaignId: 1, userId: 1 }, { unique: true });
dmDeliverySchema.index({ guildId: 1, userId: 1, status: 1, createdAt: -1 });
export type DmDeliveryDocument = InferSchemaType<typeof dmDeliverySchema>;
const existingDmDelivery = models.DmDelivery as Model<DmDeliveryDocument> | undefined;
export const DmDelivery: Model<DmDeliveryDocument> = existingDmDelivery ?? model<DmDeliveryDocument>("DmDelivery", dmDeliverySchema);
