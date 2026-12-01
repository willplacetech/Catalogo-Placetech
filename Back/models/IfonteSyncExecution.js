const mongoose = require('mongoose');

const ErroSchema = new mongoose.Schema({
  marca: { type: String, trim: true },
  mensagem: { type: String, required: true, maxlength: 500 }
}, { _id: false });

const MarcaSchema = new mongoose.Schema({
  brand: { type: String, required: true },
  status: { type: String, enum: ['complete', 'partial', 'failed'], required: true },
  pages: { type: Number, min: 0, default: 0 },
  publicProducts: { type: Number, min: 0, default: 0 },
  processed: { type: Number, min: 0, default: 0 },
  existing: { type: Number, min: 0, default: 0 },
  new: { type: Number, min: 0, default: 0 },
  unchanged: { type: Number, min: 0, default: 0 },
  updated: { type: Number, min: 0, default: 0 },
  drafts: { type: Number, min: 0, default: 0 },
  ambiguous: { type: Number, min: 0, default: 0 },
  notFound: { type: Number, min: 0, default: 0 },
  coverage: { type: mongoose.Schema.Types.Mixed, default: null },
  falhas: { type: [String], default: [] }
}, { _id: false });

const TotaisSchema = new mongoose.Schema({
  publicProducts: { type: Number, min: 0, default: 0 },
  processed: { type: Number, min: 0, default: 0 },
  existing: { type: Number, min: 0, default: 0 },
  new: { type: Number, min: 0, default: 0 },
  unchanged: { type: Number, min: 0, default: 0 },
  updated: { type: Number, min: 0, default: 0 },
  drafts: { type: Number, min: 0, default: 0 },
  ambiguous: { type: Number, min: 0, default: 0 },
  notFound: { type: Number, min: 0, default: 0 }
}, { _id: false });

const IfonteSyncExecutionSchema = new mongoose.Schema({
  mode: { type: String, enum: ['dry_run', 'apply'], required: true },
  status: { type: String, enum: ['running', 'dry_run', 'completed', 'partial', 'failed'], required: true },
  startedAt: { type: Date, required: true },
  completedAt: Date,
  brands: { type: [MarcaSchema], default: [] },
  totals: { type: TotaisSchema, default: () => ({}) },
  falhas: { type: [ErroSchema], default: [] }
}, { timestamps: true });

IfonteSyncExecutionSchema.index({ startedAt: -1 });

module.exports = mongoose.model('IfonteSyncExecution', IfonteSyncExecutionSchema);
