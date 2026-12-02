require('dotenv').config();
const mongoose = require('mongoose');

module.exports = () =>
  mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log('MongoDB tersambung'))
    .catch((e) => {
      console.error('Gagal konek MongoDB:', e.message);
      process.exit(1);
    });