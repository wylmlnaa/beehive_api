require('dotenv').config();
const express = require('express');
const cors = require('cors');
const connectDB = require('./db');
const User = require('./models/User');
const { auth, requireRole } = require('./middleware/auth');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Cek server hidup
app.get('/api/v1', (req, res) => res.json({ message: 'Bee API berjalan' }));

// Semua rute DI SINI, sebelum handler 404
app.use('/api/v1', require('./routes/auth'));
app.use('/api/v1/apiaries', require('./routes/apiaries'));
app.use('/api/v1/hives', require('./routes/hives'));
app.use('/api/v1/devices', require('./routes/devices'));
app.use('/api/v1/iot', require('./routes/iot'));
app.use('/api/v1/monitoring', require('./routes/monitoring'));
app.use('/api/v1/admin', require('./routes/admin'));

// Contoh otorisasi berbasis role: hanya admin
app.get('/api/v1/users', auth, requireRole('admin'), async (req, res) => {
  res.json(await User.find().select('name email role createdAt'));
});

// 404 untuk rute yang tidak ada (harus setelah semua rute)
app.use((req, res) => res.status(404).json({ message: 'Route not found' }));

// Penangan error global (paling akhir)
app.use((err, req, res, next) => {
  if (err.name === 'CastError') return res.status(400).json({ message: 'ID tidak valid' });
  if (err.name === 'ValidationError') return res.status(422).json({ message: err.message });
  if (err.name === 'MulterError' || err.message === 'Hanya file audio')
    return res.status(422).json({ message: err.message });
  console.error(err);
  res.status(500).json({ message: 'Server error' });
});

// Jalankan server paling terakhir
connectDB().then(() =>
  app.listen(process.env.PORT, '0.0.0.0', () =>
    console.log(`API jalan di http://localhost:${process.env.PORT}/api/v1`))
);