const router = require('express').Router();
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const SensorReading = require('../models/SensorReading');
const AudioRecording = require('../models/AudioRecording');
const { deviceAuth } = require('../middleware/deviceAuth');
const { classify } = require('../services/classifier');

fs.mkdirSync('uploads', { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: 'uploads',
    filename: (req, file, cb) =>
      cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${path.extname(file.originalname) || '.wav'}`),
  }),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) =>
    /audio|octet-stream/.test(file.mimetype) ? cb(null, true) : cb(new Error('Hanya file audio')),
});

router.use(deviceAuth);

const num = (v) => (v === undefined || v === '' ? undefined : Number(v));

// POST /iot/readings  -> satu data, atau array berisi banyak data
router.post('/readings', async (req, res, next) => {
  try {
    const items = Array.isArray(req.body) ? req.body : [req.body];
    const docs = [];
    for (const it of items) {
      const temperature = num(it.temperature);
      const outsideTemperature = num(it.outsideTemperature);
      const humidity = num(it.humidity);
      const weight = num(it.weight);
      if ([temperature, outsideTemperature, humidity, weight].every((v) => v === undefined || Number.isNaN(v)))
        return res.status(422).json({ message: 'Minimal satu dari temperature/outsideTemperature/humidity/weight' });
      if (humidity !== undefined && (humidity < 0 || humidity > 100))
        return res.status(422).json({ message: 'humidity harus 0-100' });

      docs.push({
        hive: req.device.hive, device: req.device._id,
        temperature, outsideTemperature, humidity, weight,
        recordedAt: it.recordedAt ? new Date(it.recordedAt) : new Date(),
      });
    }
    await SensorReading.insertMany(docs);
    res.status(201).json({ saved: docs.length });
  } catch (e) { next(e); }
});

// POST /iot/audio  (multipart, field: audio, opsional durationSec)
router.post('/audio', upload.single('audio'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(422).json({ message: 'File audio wajib (field: audio)' });

    const rec = await AudioRecording.create({
      hive: req.device.hive, device: req.device._id,
      filePath: req.file.path, durationSec: num(req.body.durationSec),
    });

    res.status(201).json(rec);
    try {
      const result = await classify(rec.filePath);
      if (result) {
        rec.label = result.label; rec.confidence = result.confidence; rec.status = 'done';
        await rec.save();
      }
    } catch (err) {
      console.error('Klasifikasi gagal:', err.message);
      rec.status = 'failed'; await rec.save();
    }
  } catch (e) { next(e); }
});

module.exports = router;