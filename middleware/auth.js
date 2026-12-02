const User = require('../models/User');

// Autentikasi: siapa kamu? (cek token)
exports.auth = async (req, res, next) => {
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) return res.status(401).json({ message: 'Unauthenticated' });

    const user = await User.findOne({ apiToken: token }).select('name email role');
    if (!user) return res.status(401).json({ message: 'Unauthenticated' });

    req.user = user;
    next();
  } catch (e) { next(e); }
};

// Otorisasi: bolehkah kamu? (cek role)
exports.requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user.role)
    ? next()
    : res.status(403).json({ message: 'Forbidden' });