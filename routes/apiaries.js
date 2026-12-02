const router = require('express').Router();
const Apiary = require('../models/Apiary');
const Hive = require('../models/Hive');
const { auth } = require('../middleware/auth');

router.use(auth); // semua endpoint di sini wajib login

// Admin boleh lihat semua, user biasa hanya miliknya
const scope = (req) => (req.user.role === 'admin' ? {} : { user: req.user._id });

// CREATE
router.post('/', async (req, res, next) => {
  try {
    const { name, location, description } = req.body;
    if (!name) return res.status(422).json({ message: 'name wajib diisi' });
    const item = await Apiary.create({ user: req.user._id, name, location, description });
    res.status(201).json(item);
  } catch (e) { next(e); }
});

// READ (list)
router.get('/', async (req, res, next) => {
  try {
    res.json(await Apiary.find(scope(req)).sort({ createdAt: -1 }));
  } catch (e) { next(e); }
});

// READ (detail)
router.get('/:id', async (req, res, next) => {
  try {
    const item = await Apiary.findOne({ _id: req.params.id, ...scope(req) });
    if (!item) return res.status(404).json({ message: 'Not found' });
    res.json(item);
  } catch (e) { next(e); }
});

// UPDATE
router.put('/:id', async (req, res, next) => {
  try {
    const { name, location, description } = req.body;
    const item = await Apiary.findOneAndUpdate(
      { _id: req.params.id, ...scope(req) },
      { name, location, description },
      { new: true, runValidators: true, omitUndefined: true }
    );
    if (!item) return res.status(404).json({ message: 'Not found' });
    res.json(item);
  } catch (e) { next(e); }
});

// DELETE (hive di dalamnya ikut dihapus)
router.delete('/:id', async (req, res, next) => {
  try {
    const item = await Apiary.findOneAndDelete({ _id: req.params.id, ...scope(req) });
    if (!item) return res.status(404).json({ message: 'Not found' });
    await Hive.deleteMany({ apiary: item._id });
    res.json({ message: 'Deleted' });
  } catch (e) { next(e); }
});

module.exports = router;