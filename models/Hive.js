const mongoose = require('mongoose');

const thresholdSchema = new mongoose.Schema(
  {
    tempMin: { type: Number, default: 30 },
    tempMax: { type: Number, default: 38 },
    humidityMax: { type: Number, default: 80 },
    weightDropKg: { type: Number, default: 2 },
  },
  { _id: false }
);

const hiveSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    apiary: { type: mongoose.Schema.Types.ObjectId, ref: 'Apiary', required: true },
    name: { type: String, required: true },
    status: { type: String, enum: ['active', 'inactive', 'weak'], default: 'active' },
    species: {
      type: String,
      enum: ['apis_mellifera', 'apis_cerana', 'trigona', 'apis_dorsata', 'other'],
      default: 'apis_mellifera',
    },
    hiveType: {
      type: String,
      enum: ['langstroth', 'topbar', 'traditional', 'klanceng_box', 'other'],
      default: 'langstroth',
    },
    frameCount: { type: Number, min: 0, max: 100, default: 8 },
    queenStatus: {
      type: String,
      enum: ['present', 'new', 'weak', 'queenless', 'unknown'],
      default: 'present',
    },
    installedAt: Date,
    thresholds: { type: thresholdSchema, default: () => ({}) },
    notes: String,
  },
  { timestamps: true }
);

hiveSchema.set('toJSON', {
  transform: (_, ret) => { ret.id = ret._id; delete ret._id; delete ret.__v; },
});

module.exports = mongoose.model('Hive', hiveSchema);
