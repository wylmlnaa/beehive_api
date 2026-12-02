const bcrypt = require('bcryptjs');
const connectDB = require('./db');
const User = require('./models/User');

(async () => {
  await connectDB();
  await User.deleteMany({ email: { $in: ['admin@example.com', 'test@example.com'] } });
  await User.create([
    { name: 'Admin', email: 'admin@example.com', role: 'admin', password: await bcrypt.hash('admin123', 10) },
    { name: 'Tester', email: 'test@example.com', role: 'user', password: await bcrypt.hash('rahasia123', 10) },
  ]);
  console.log('Seed selesai');
  process.exit();
})();