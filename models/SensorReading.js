const mongoose = require('mongoose');

const readingSchema = new mongoose.Schema({
  hive: { type: mongoose.Schema.Types.ObjectId, ref: 'Hive', required: true },
  device: { type: mongoose.Schema.Types.ObjectId, ref: 'Device', required: true },
  temperature: Number,        // °C (suhu dalam sarang)
  outsideTemperature: Number, // °C (suhu luar sarang)
  humidity: Number,           // %
  weight: Number,             // kg
  recordedAt: { type: Date, default: Date.now },
});

readingSchema.index({ hive: 1, recordedAt: -1 }); // query per sarang + waktu jadi cepat

readingSchema.set('toJSON', {
  transform: (_, ret) => { ret.id = ret._id; delete ret._id; delete ret.__v; },
});

module.exports = mongoose.model('SensorReading', readingSchema);