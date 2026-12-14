import mongoose, { type InferSchemaType, type Model } from "mongoose";

const { model, models, Schema } = mongoose;

const teamSessionSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  kind: { type: String, enum: ["attendance", "active-check"], required: true },
  channelId: { type: String, required: true },
  createdBy: { type: String, required: true },
  roleIds: { type: [String], default: [] },
  eligibleUserIds: { type: [String], default: [] },
  participantIds: { type: [String], default: [] },
  status: { type: String, enum: ["active", "ended"], default: "active", index: true },
  startedAt: { type: Date, default: Date.now },
  endedAt: { type: Date, default: null }
}, { timestamps: true });

teamSessionSchema.index({ guildId: 1, kind: 1, status: 1 });
export type TeamSessionDocument = InferSchemaType<typeof teamSessionSchema>;
const existingTeamSession = models.TeamSession as Model<TeamSessionDocument> | undefined;
export const TeamSession: Model<TeamSessionDocument> = existingTeamSession ?? model<TeamSessionDocument>("TeamSession", teamSessionSchema);
