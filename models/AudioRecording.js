const mongoose = require('mongoose');

const audioSchema = new mongoose.Schema({
  hive: { type: mongoose.Schema.Types.ObjectId, ref: 'Hive', required: true },
  device: { type: mongoose.Schema.Types.ObjectId, ref: 'Device', required: true },
  filePath: { type: String, required: true },
  durationSec: Number,
  status: { type: String, enum: ['pending', 'done', 'failed'], default: 'pending' },
  label: { type: String, enum: ['healthy', 'stressed', 'swarming', 'queenless', null], default: null },
  confidence: Number, // 0..1
  recordedAt: { type: Date, default: Date.now },
});

audioSchema.index({ hive: 1, recordedAt: -1 });

audioSchema.set('toJSON', {
  transform: (_, ret) => { ret.id = ret._id; delete ret._id; delete ret.__v; delete ret.filePath; },
});

module.exports = mongoose.model('AudioRecording', audioSchema);