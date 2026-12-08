const mongoose = require('mongoose');

const apiKeySchema = new mongoose.Schema({
  provider: {
    type: String,
    required: true,
    unique: true,
    enum: ['openai', 'groq', 'google']
  },
  ciphertext: { type: String, required: true, select: false },
  iv: { type: String, required: true, select: false },
  authTag: { type: String, required: true, select: false }
}, { timestamps: true });

module.exports = mongoose.model('ApiKey', apiKeySchema);
