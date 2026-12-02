const mongoose = require('mongoose');

const deviceSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    hive: { type: mongoose.Schema.Types.ObjectId, ref: 'Hive', required: true },
    name: { type: String, required: true },
    keyHash: { type: String, required: true, index: true }, // hash API key, bukan key aslinya
    lastSeenAt: Date,
  },
  { timestamps: true }
);

deviceSchema.set('toJSON', {
  transform: (_, ret) => { ret.id = ret._id; delete ret._id; delete ret.__v; delete ret.keyHash; },
});

module.exports = mongoose.model('Device', deviceSchema);