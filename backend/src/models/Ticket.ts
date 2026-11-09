import mongoose, { type InferSchemaType, type Model } from "mongoose";

const { model, models, Schema } = mongoose;

const ticketSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  channelId: { type: String, required: true, unique: true },
  openerId: { type: String, required: true, index: true },
  categoryId: { type: String, required: true },
  claimedBy: { type: String, default: "" },
  status: { type: String, enum: ["open", "closed"], default: "open" }
}, { timestamps: true });

ticketSchema.index({ guildId: 1, openerId: 1 }, { unique: true, partialFilterExpression: { status: "open" } });

type TicketDocument = InferSchemaType<typeof ticketSchema>;
const existingTicket = models.Ticket as Model<TicketDocument> | undefined;
export const Ticket: Model<TicketDocument> = existingTicket ?? model<TicketDocument>("Ticket", ticketSchema);
