const crypto = require('crypto');
const Device = require('../models/Device');

const hashKey = (key) => crypto.createHash('sha256').update(key).digest('hex');

// Alat IoT mengirim header:  x-device-key: <key>
exports.deviceAuth = async (req, res, next) => {
  try {
    const key = req.headers['x-device-key'];
    if (!key) return res.status(401).json({ message: 'Device key required' });

    const device = await Device.findOne({ keyHash: hashKey(key) });
    if (!device) return res.status(401).json({ message: 'Invalid device key' });

    device.lastSeenAt = new Date();
    await device.save();
    req.device = device;
    next();
  } catch (e) { next(e); }
};

exports.hashKey = hashKey;