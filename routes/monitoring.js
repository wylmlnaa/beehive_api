const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const Hive = require('../models/Hive');
const Device = require('../models/Device');
const SensorReading = require('../models/SensorReading');
const AudioRecording = require('../models/AudioRecording');
const { auth } = require('../middleware/auth');
const { classify } = require('../services/classifier');

router.use(auth);

// Pastikan sarang milik user (admin boleh semua)
async function ownHive(req, res, next) {
  try {
    const filter = { _id: req.params.hiveId };
    if (req.user.role !== 'admin') filter.user = req.user._id;
    const hive = await Hive.findOne(filter);
    if (!hive) return res.status(404).json({ message: 'Hive tidak ditemukan' });
    req.hive = hive;
    next();
  } catch (e) { next(e); }
}

// GET /monitoring/:hiveId/readings?from=2026-11-01&to=2026-11-11&limit=200
router.get('/:hiveId/readings', ownHive, async (req, res, next) => {
  try {
    const q = { hive: req.hive._id };
    if (req.query.from || req.query.to) {
      q.recordedAt = {};
      if (req.query.from) q.recordedAt.$gte = new Date(req.query.from);
      if (req.query.to) q.recordedAt.$lte = new Date(req.query.to);
    }
    const limit = Math.min(Number(req.query.limit) || 200, 1000);
    res.json(await SensorReading.find(q).sort({ recordedAt: -1 }).limit(limit));
  } catch (e) { next(e); }
});

// GET /monitoring/:hiveId/latest  -> data sensor terbaru + suara terbaru + peringatan + device
router.get('/:hiveId/latest', ownHive, async (req, res, next) => {
  try {
    const [reading, audio, recent, devices] = await Promise.all([
      SensorReading.findOne({ hive: req.hive._id }).sort({ recordedAt: -1 }),
      AudioRecording.findOne({ hive: req.hive._id }).sort({ recordedAt: -1 }),
      SensorReading.find({ hive: req.hive._id, weight: { $ne: null } }).sort({ recordedAt: -1 }).limit(2),
      Device.find({ hive: req.hive._id }).sort({ lastSeenAt: -1 }),
    ]);

    const t = req.hive.thresholds || {};
    const tempMin = t.tempMin ?? 30;
    const tempMax = t.tempMax ?? 38;
    const humidityMax = t.humidityMax ?? 80;
    const weightDropKg = t.weightDropKg ?? 2;

    const alerts = [];
    if (reading?.temperature != null && reading.temperature > tempMax)
      alerts.push(`Suhu sarang terlalu tinggi (> ${tempMax}°C)`);
    if (reading?.temperature != null && reading.temperature < tempMin)
      alerts.push(`Suhu sarang terlalu rendah (< ${tempMin}°C)`);
    if (reading?.humidity != null && reading.humidity > humidityMax)
      alerts.push(`Kelembapan terlalu tinggi (> ${humidityMax}%)`);
    if (recent.length === 2 && recent[1].weight - recent[0].weight > weightDropKg)
      alerts.push(`Berat turun drastis (> ${weightDropKg} kg, kemungkinan swarming / panen)`);
    if (audio && audio.status === 'done' && audio.label && audio.label !== 'healthy')
      alerts.push(`Suara AI terdeteksi: ${audio.label}`);

    res.json({ reading, audio, alerts, hive: req.hive, devices });
  } catch (e) { next(e); }
});

// GET /monitoring/:hiveId/audio  -> riwayat hasil deteksi
router.get('/:hiveId/audio', ownHive, async (req, res, next) => {
  try {
    res.json(await AudioRecording.find({ hive: req.hive._id }).sort({ recordedAt: -1 }).limit(50));
  } catch (e) { next(e); }
});

// POST /monitoring/:hiveId/audio/:audioId/analyze -> analisis ulang rekaman dengan layanan AI
router.post('/:hiveId/audio/:audioId/analyze', ownHive, async (req, res, next) => {
  try {
    const rec = await AudioRecording.findOne({ _id: req.params.audioId, hive: req.hive._id });
    if (!rec) return res.status(404).json({ message: 'Rekaman tidak ditemukan' });
    if (!fs.existsSync(path.resolve(rec.filePath)))
      return res.status(404).json({ message: 'File audio tidak tersedia di server' });

    const result = await classify(rec.filePath);
    if (!result)
      return res.status(503).json({ message: 'Layanan AI (ML_URL) belum dikonfigurasi di server' });

    rec.label = result.label;
    rec.confidence = result.confidence;
    rec.status = 'done';
    await rec.save();
    res.json(rec);
  } catch (e) {
    next(e);
  }
});

// GET /monitoring/:hiveId/audio/:audioId/file  -> unduh/putar rekaman
router.get('/:hiveId/audio/:audioId/file', ownHive, async (req, res, next) => {
  try {
    const rec = await AudioRecording.findOne({ _id: req.params.audioId, hive: req.hive._id });
    if (!rec) return res.status(404).json({ message: 'Not found' });
    if (!fs.existsSync(path.resolve(rec.filePath)))
      return res.status(404).json({ message: 'File audio tidak ditemukan di server' });
    res.sendFile(path.resolve(rec.filePath));
  } catch (e) { next(e); }
});

module.exports = router;
