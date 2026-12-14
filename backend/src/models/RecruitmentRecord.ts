import mongoose, { type InferSchemaType, type Model } from "mongoose";

const { model, models, Schema } = mongoose;

const recruitmentRecordSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  userId: { type: String, required: true },
  recruiterId: { type: String, required: true },
  active: { type: Boolean, default: true, index: true },
  joinedAt: { type: Date, default: Date.now }
}, { timestamps: true });

recruitmentRecordSchema.index({ guildId: 1, userId: 1 }, { unique: true });
recruitmentRecordSchema.index({ guildId: 1, recruiterId: 1, active: 1 });
export type RecruitmentRecordDocument = InferSchemaType<typeof recruitmentRecordSchema>;
const existingRecruitmentRecord = models.RecruitmentRecord as Model<RecruitmentRecordDocument> | undefined;
export const RecruitmentRecord: Model<RecruitmentRecordDocument> = existingRecruitmentRecord
  ?? model<RecruitmentRecordDocument>("RecruitmentRecord", recruitmentRecordSchema);
