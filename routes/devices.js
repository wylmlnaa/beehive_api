const router = require('express').Router();
const crypto = require('crypto');
const Device = require('../models/Device');
const Hive = require('../models/Hive');
const { auth } = require('../middleware/auth');
const { hashKey } = require('../middleware/deviceAuth');

router.use(auth);

// POST /devices  {hive, name}  -> key hanya ditampilkan SEKALI
router.post('/', async (req, res, next) => {
  try {
    const { hive, name } = req.body;
    if (!hive || !name) return res.status(422).json({ message: 'hive dan name wajib diisi' });

    const owned = await Hive.findOne({ _id: hive, user: req.user._id });
    if (!owned) return res.status(404).json({ message: 'Hive tidak ditemukan' });

    const key = crypto.randomBytes(24).toString('hex');
    const device = await Device.create({ user: req.user._id, hive, name, keyHash: hashKey(key) });
    res.status(201).json({ device, deviceKey: key });
  } catch (e) { next(e); }
});

router.get('/', async (req, res, next) => {
  try { res.json(await Device.find({ user: req.user._id })); } catch (e) { next(e); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const d = await Device.findOneAndDelete({ _id: req.params.id, user: req.user._id });
    if (!d) return res.status(404).json({ message: 'Not found' });
    res.json({ message: 'Deleted' });
  } catch (e) { next(e); }
});

module.exports = router;