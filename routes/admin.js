const router = require('express').Router();
const User = require('../models/User');
const Apiary = require('../models/Apiary');
const Hive = require('../models/Hive');
const Device = require('../models/Device');
const SensorReading = require('../models/SensorReading');
const AudioRecording = require('../models/AudioRecording');
const { auth, requireRole } = require('../middleware/auth');

router.use(auth, requireRole('admin'));

// GET /api/v1/admin/overview -> ringkasan statistik global
router.get('/overview', async (req, res, next) => {
  try {
    const onlineSince = new Date(Date.now() - 15 * 60 * 1000);

    const [
      users,
      admins,
      apiaries,
      hives,
      devices,
      onlineDevices,
      readings,
      audios,
      hiveAgg,
      audioAgg,
      recentAudios,
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ role: 'admin' }),
      Apiary.countDocuments(),
      Hive.countDocuments(),
      Device.countDocuments(),
      Device.countDocuments({ lastSeenAt: { $gte: onlineSince } }),
      SensorReading.countDocuments(),
      AudioRecording.countDocuments(),
      Hive.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      AudioRecording.aggregate([
        { $group: { _id: { $ifNull: ['$label', '$status'] }, count: { $sum: 1 } } },
      ]),
      AudioRecording.find()
        .sort({ recordedAt: -1 })
        .limit(8)
        .populate('hive', 'name status'),
    ]);

    const hiveStatus = { active: 0, weak: 0, inactive: 0 };
    for (const row of hiveAgg) {
      if (row._id && hiveStatus[row._id] !== undefined) hiveStatus[row._id] = row.count;
    }

    const audioLabels = { healthy: 0, stressed: 0, swarming: 0, queenless: 0, pending: 0 };
    for (const row of audioAgg) {
      if (row._id && audioLabels[row._id] !== undefined) audioLabels[row._id] = row.count;
    }

    res.json({
      counts: {
        users,
        admins,
        apiaries,
        hives,
        devices,
        onlineDevices,
        readings,
        audios,
      },
      hiveStatus,
      audioLabels,
      recentAudios,
    });
  } catch (e) {
    next(e);
  }
});

// GET /api/v1/admin/users -> daftar user beserta jumlah apiary, sarang, alat IoT
router.get('/users', async (req, res, next) => {
  try {
    const [users, apiaryAgg, hiveAgg, deviceAgg] = await Promise.all([
      User.find().select('name email role createdAt').sort({ createdAt: -1 }).lean(),
      Apiary.aggregate([{ $group: { _id: '$user', count: { $sum: 1 } } }]),
      Hive.aggregate([{ $group: { _id: '$user', count: { $sum: 1 } } }]),
      Device.aggregate([{ $group: { _id: '$user', count: { $sum: 1 } } }]),
    ]);

    const toMap = (rows) => Object.fromEntries(rows.map((r) => [String(r._id), r.count]));
    const apiaryMap = toMap(apiaryAgg);
    const hiveMap = toMap(hiveAgg);
    const deviceMap = toMap(deviceAgg);

    res.json(
      users.map((u) => {
        const id = String(u._id);
        return {
          id,
          name: u.name,
          email: u.email,
          role: u.role,
          createdAt: u.createdAt,
          apiaryCount: apiaryMap[id] || 0,
          hiveCount: hiveMap[id] || 0,
          deviceCount: deviceMap[id] || 0,
        };
      })
    );
  } catch (e) {
    next(e);
  }
});

// PUT /api/v1/admin/users/:id/role -> ubah role user ('user' | 'admin')
router.put('/users/:id/role', async (req, res, next) => {
  try {
    const { role } = req.body;
    if (!['user', 'admin'].includes(role)) {
      return res.status(422).json({ message: 'Role harus user atau admin' });
    }
    if (String(req.params.id) === String(req.user._id) && role !== 'admin') {
      return res.status(400).json({ message: 'Tidak dapat menurunkan role akun sendiri' });
    }
    const user = await User.findByIdAndUpdate(
      req.params.id,
      { role },
      { new: true, runValidators: true }
    ).select('name email role createdAt');
    if (!user) return res.status(404).json({ message: 'User tidak ditemukan' });
    res.json({
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
    });
  } catch (e) {
    next(e);
  }
});

// DELETE /api/v1/admin/users/:id -> hapus user beserta seluruh data miliknya
router.delete('/users/:id', async (req, res, next) => {
  try {
    if (String(req.params.id) === String(req.user._id)) {
      return res.status(400).json({ message: 'Tidak dapat menghapus akun sendiri' });
    }
    const user = await User.findByIdAndDelete(req.params.id);
    if (!user) return res.status(404).json({ message: 'User tidak ditemukan' });

    const userHives = await Hive.find({ user: user._id }).select('_id');
    const hiveIds = userHives.map((h) => h._id);

    await Promise.all([
      Apiary.deleteMany({ user: user._id }),
      Hive.deleteMany({ user: user._id }),
      Device.deleteMany({ user: user._id }),
      SensorReading.deleteMany({ hive: { $in: hiveIds } }),
      AudioRecording.deleteMany({ hive: { $in: hiveIds } }),
    ]);

    res.json({ message: 'User dan seluruh datanya berhasil dihapus' });
  } catch (e) {
    next(e);
  }
});

// GET /api/v1/admin/hives -> daftar semua sarang lintas user
router.get('/hives', async (req, res, next) => {
  try {
    const [hives, deviceAgg] = await Promise.all([
      Hive.find()
        .sort({ createdAt: -1 })
        .populate('user', 'name email')
        .populate('apiary', 'name location')
        .lean(),
      Device.aggregate([{ $group: { _id: '$hive', count: { $sum: 1 } } }]),
    ]);

    const deviceMap = Object.fromEntries(deviceAgg.map((r) => [String(r._id), r.count]));
    res.json(
      hives.map((h) => ({
        id: String(h._id),
        name: h.name,
        status: h.status,
        species: h.species,
        hiveType: h.hiveType,
        frameCount: h.frameCount,
        queenStatus: h.queenStatus,
        createdAt: h.createdAt,
        user: h.user ? { id: String(h.user._id), name: h.user.name, email: h.user.email } : null,
        apiary: h.apiary
          ? { id: String(h.apiary._id), name: h.apiary.name, location: h.apiary.location }
          : null,
        deviceCount: deviceMap[String(h._id)] || 0,
      }))
    );
  } catch (e) {
    next(e);
  }
});

module.exports = router;
