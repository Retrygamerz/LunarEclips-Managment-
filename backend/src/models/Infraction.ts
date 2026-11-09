import mongoose, { type InferSchemaType, type Model } from "mongoose";

const { model, models, Schema } = mongoose;

const infractionSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  userId: { type: String, required: true, index: true },
  moderatorId: { type: String, required: true },
  type: { type: String, enum: ["mute", "ban", "unban", "kick", "softban", "warn", "purge", "automod"], required: true },
  reason: { type: String, required: true, maxlength: 1000 },
  expiresAt: { type: Date, default: null },
  active: { type: Boolean, default: true },
  metadata: { type: Schema.Types.Mixed, default: {} }
}, { timestamps: true });

infractionSchema.index({ active: 1, expiresAt: 1 });
export type InfractionDocument = InferSchemaType<typeof infractionSchema>;
const existingInfraction = models.Infraction as Model<InfractionDocument> | undefined;
export const Infraction: Model<InfractionDocument> = existingInfraction ?? model<InfractionDocument>("Infraction", infractionSchema);
