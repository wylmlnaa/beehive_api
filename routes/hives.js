const router = require('express').Router();
const Hive = require('../models/Hive');
const Apiary = require('../models/Apiary');
const SensorReading = require('../models/SensorReading');
const { auth } = require('../middleware/auth');
const { seedHiveDummy } = require('../services/dummySeeder');

router.use(auth);
const scope = (req) => (req.user.role === 'admin' ? {} : { user: req.user._id });

function pickHiveFields(body) {
  const {
    name,
    status,
    species,
    hiveType,
    frameCount,
    queenStatus,
    installedAt,
    thresholds,
    notes,
  } = body;

  const data = {};
  if (name !== undefined) data.name = name;
  if (status !== undefined) data.status = status;
  if (species !== undefined) data.species = species;
  if (hiveType !== undefined) data.hiveType = hiveType;
  if (frameCount !== undefined) data.frameCount = Number(frameCount);
  if (queenStatus !== undefined) data.queenStatus = queenStatus;
  if (installedAt !== undefined) data.installedAt = installedAt ? new Date(installedAt) : null;
  if (notes !== undefined) data.notes = notes;
  if (thresholds && typeof thresholds === 'object') {
    data.thresholds = {
      tempMin: thresholds.tempMin !== undefined ? Number(thresholds.tempMin) : 30,
      tempMax: thresholds.tempMax !== undefined ? Number(thresholds.tempMax) : 38,
      humidityMax: thresholds.humidityMax !== undefined ? Number(thresholds.humidityMax) : 80,
      weightDropKg: thresholds.weightDropKg !== undefined ? Number(thresholds.weightDropKg) : 2,
    };
  }
  return data;
}

router.post('/', async (req, res, next) => {
  try {
    const { apiary, name } = req.body;
    if (!apiary || !name) return res.status(422).json({ message: 'apiary dan name wajib diisi' });

    const owner = await Apiary.findOne({ _id: apiary, ...scope(req) });
    if (!owner) return res.status(404).json({ message: 'Apiary tidak ditemukan' });

    const hive = await Hive.create({
      user: req.user._id,
      apiary,
      ...pickHiveFields(req.body),
    });
    res.status(201).json(hive);

    // Auto-seed dummy data di background (tidak blok response)
    const hiveCount = await Hive.countDocuments({ user: req.user._id });
    seedHiveDummy(hive, { index: hiveCount - 1 }).catch(() => {});
  } catch (e) { next(e); }
});

router.get('/', async (req, res, next) => {
  try {
    const filter = { ...scope(req) };
    if (req.query.apiary) filter.apiary = req.query.apiary; // ?apiary=<id>
    res.json(await Hive.find(filter).sort({ createdAt: -1 }));
  } catch (e) { next(e); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const item = await Hive.findOne({ _id: req.params.id, ...scope(req) });
    if (!item) return res.status(404).json({ message: 'Not found' });
    res.json(item);
  } catch (e) { next(e); }
});

router.put('/:id', async (req, res, next) => {
  try {
    const item = await Hive.findOneAndUpdate(
      { _id: req.params.id, ...scope(req) },
      pickHiveFields(req.body),
      { new: true, runValidators: true, omitUndefined: true }
    );
    if (!item) return res.status(404).json({ message: 'Not found' });
    res.json(item);
  } catch (e) { next(e); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const item = await Hive.findOneAndDelete({ _id: req.params.id, ...scope(req) });
    if (!item) return res.status(404).json({ message: 'Not found' });
    res.json({ message: 'Deleted' });
  } catch (e) { next(e); }
});

// POST /hives/:id/simulate – isi ulang data simulasi (force)
router.post('/:id/simulate', async (req, res, next) => {
  try {
    const hive = await Hive.findOne({ _id: req.params.id, ...scope(req) });
    if (!hive) return res.status(404).json({ message: 'Hive tidak ditemukan' });

    // Hapus data lama agar fresh
    await SensorReading.deleteMany({ hive: hive._id });
    const AudioRecording = require('../models/AudioRecording');
    await AudioRecording.deleteMany({ hive: hive._id });

    const result = await seedHiveDummy(hive, { force: true });
    res.json({ message: 'Data simulasi berhasil dibuat', ...result });
  } catch (e) { next(e); }
});

module.exports = router;
