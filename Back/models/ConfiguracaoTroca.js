const mongoose = require('mongoose');

const ConfiguracaoTrocaSchema = new mongoose.Schema({
  chave: { type: String, required: true, unique: true, enum: ['troca'] },
  checklist: {
    type: [{ type: String, trim: true, maxlength: 200 }],
    default: []
  },
  modeloMinimoAceito: {
    type: String,
    trim: true,
    default: 'iPhone 14',
    maxlength: 20,
    match: /^iPhone\s+\d{1,2}$/i
  }
}, { timestamps: true });

module.exports = mongoose.model('ConfiguracaoTroca', ConfiguracaoTrocaSchema);
