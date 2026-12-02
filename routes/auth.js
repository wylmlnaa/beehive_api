const router = require('express').Router();
const multer = require('multer');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const User = require('../models/User');
const { auth } = require('../middleware/auth');

const upload = multer();

// POST /api/v1/register
router.post('/register', upload.none(), async (req, res, next) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password || password.length < 6)
      return res.status(422).json({ message: 'name, email, dan password (min 6 karakter) wajib diisi' });

    if (await User.findOne({ email }))
      return res.status(409).json({ message: 'Email sudah terdaftar' });

    const user = await User.create({
      name, email, password: await bcrypt.hash(password, 10),
    });
    res.status(201).json({ id: user._id, name: user.name, email: user.email });
  } catch (e) { next(e); }
});

// POST /api/v1/login
router.post('/login', upload.none(), async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const u = await User.findOne({ email });
    if (!u || !u.password || !(await bcrypt.compare(password || '', u.password)))
      return res.status(401).json({ message: 'Invalid credentials' });

    u.apiToken = crypto.randomBytes(32).toString('hex');
    await u.save();
    res.json({ token: u.apiToken, user: { id: u._id, name: u.name, email: u.email, role: u.role } });
  } catch (e) { next(e); }
});

// Helper verifikasi token Google (idToken / accessToken)
async function verifyGoogleTokens({ idToken, accessToken }) {
  if (!idToken && !accessToken) {
    const err = new Error('idToken atau accessToken Google wajib dikirim');
    err.status = 422;
    throw err;
  }

  let profile = null;
  if (idToken) {
    const resp = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
    );
    if (!resp.ok) {
      const err = new Error('Token Google tidak valid');
      err.status = 401;
      throw err;
    }
    const info = await resp.json();
    const expectedClientId = process.env.GOOGLE_CLIENT_ID;
    if (expectedClientId && info.aud !== expectedClientId) {
      const err = new Error('Google Client ID tidak cocok');
      err.status = 401;
      throw err;
    }
    profile = {
      sub: info.sub,
      email: info.email,
      name: info.name,
      emailVerified: info.email_verified === 'true' || info.email_verified === true,
    };
  } else {
    const resp = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!resp.ok) {
      const err = new Error('Access token Google tidak valid');
      err.status = 401;
      throw err;
    }
    const info = await resp.json();
    profile = {
      sub: info.sub,
      email: info.email,
      name: info.name,
      emailVerified: info.email_verified === true,
    };
  }

  if (!profile?.email || !profile?.sub) {
    const err = new Error('Profil Google tidak lengkap');
    err.status = 401;
    throw err;
  }
  if (profile.emailVerified === false) {
    const err = new Error('Email Google belum terverifikasi');
    err.status = 401;
    throw err;
  }
  return profile;
}

// POST /api/v1/auth/google -> SSO Login Google (tolak jika belum terdaftar)
router.post('/auth/google', async (req, res, next) => {
  try {
    const profile = await verifyGoogleTokens(req.body || {});
    const u = await User.findOne({ $or: [{ googleId: profile.sub }, { email: profile.email }] });
    if (!u) {
      return res.status(404).json({
        code: 'GOOGLE_NOT_REGISTERED',
        message: 'Akun Google belum terdaftar. Silakan daftar terlebih dahulu.',
        googleProfile: {
          email: profile.email,
          name: profile.name || profile.email.split('@')[0],
        },
      });
    }
    if (!u.googleId) u.googleId = profile.sub;

    u.apiToken = crypto.randomBytes(32).toString('hex');
    await u.save();

    res.json({
      token: u.apiToken,
      user: { id: u._id, name: u.name, email: u.email, role: u.role },
    });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ message: e.message });
    next(e);
  }
});

// POST /api/v1/auth/google/register -> Daftar akun baru memakai akun Google
router.post('/auth/google/register', async (req, res, next) => {
  try {
    const profile = await verifyGoogleTokens(req.body || {});
    const existing = await User.findOne({
      $or: [{ googleId: profile.sub }, { email: profile.email }],
    });
    if (existing) {
      return res.status(409).json({ message: 'Akun Google ini sudah terdaftar, silakan masuk.' });
    }

    const customName = (req.body?.name || '').toString().trim();
    const u = await User.create({
      name: customName || profile.name || profile.email.split('@')[0],
      email: profile.email,
      googleId: profile.sub,
      authProvider: 'google',
      role: 'user',
      apiToken: crypto.randomBytes(32).toString('hex'),
    });

    res.status(201).json({
      token: u.apiToken,
      user: { id: u._id, name: u.name, email: u.email, role: u.role },
    });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ message: e.message });
    next(e);
  }
});

// POST /api/v1/logout
router.post('/logout', auth, async (req, res, next) => {
  try {
    await User.updateOne({ _id: req.user._id }, { $unset: { apiToken: 1 } });
    res.json({ message: 'Logged out' });
  } catch (e) { next(e); }
});

// GET /api/v1/me
router.get('/me', auth, (req, res) => res.json(req.user));

module.exports = router;