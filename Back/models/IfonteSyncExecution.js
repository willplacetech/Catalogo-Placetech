const mongoose = require('mongoose');

const ErroSchema = new mongoose.Schema({
  marca: { type: String, trim: true },
  failureCode: { type: String, trim: true, maxlength: 40 },
  mensagem: { type: String, required: true, maxlength: 500 }
}, { _id: false });

const EscopoSchema = new mongoose.Schema({
  query: { type: String, trim: true, maxlength: 200, default: '' },
  category: { type: String, trim: true, maxlength: 120, default: '' },
  condition: { type: String, trim: true, maxlength: 80, default: '' },
  observedResults: { type: Number, min: 0, max: 20, default: 0 },
  resultLimit: { type: Number, min: 1, max: 20, default: 20 }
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
  notFound: { type: Number, min: 0, default: 0 },
  missing: { type: Number, min: 0, default: 0 },
  already_tracked: { type: Number, min: 0, default: 0 },
  catalog_match: { type: Number, min: 0, default: 0 },
  invalid: { type: Number, min: 0, default: 0 },
  created: { type: Number, min: 0, default: 0 }
}, { _id: false });

const IfonteSyncExecutionSchema = new mongoose.Schema({
  mode: { type: String, enum: ['dry_run', 'apply', 'diagnostic'], required: true },
  trigger: {
    type: String,
    enum: ['scheduled', 'manual_preview', 'manual_sync'],
    default: 'scheduled'
  },
  scope: { type: EscopoSchema, default: undefined },
  failureCode: { type: String, trim: true, maxlength: 40 },
  status: { type: String, enum: ['running', 'dry_run', 'completed', 'partial', 'failed', 'blocked'], required: true },
  startedAt: { type: Date, required: true },
  completedAt: Date,
  brands: { type: [MarcaSchema], default: [] },
  totals: { type: TotaisSchema, default: () => ({}) },
  candidates: { type: [mongoose.Schema.Types.Mixed], default: [] },
  falhas: { type: [ErroSchema], default: [] }
}, { timestamps: true });

IfonteSyncExecutionSchema.index({ startedAt: -1 });

module.exports = mongoose.model('IfonteSyncExecution', IfonteSyncExecutionSchema);
