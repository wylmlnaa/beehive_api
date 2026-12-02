const crypto = require('crypto');
const connectDB = require('./db');
const User = require('./models/User');
const Apiary = require('./models/Apiary');
const Hive = require('./models/Hive');
const Device = require('./models/Device');
const SensorReading = require('./models/SensorReading');
const AudioRecording = require('./models/AudioRecording');
const { hashKey } = require('./middleware/deviceAuth');

const rand = (min, max) => min + Math.random() * (max - min);

(async () => {
  await connectDB();

  const user = await User.findOne({ email: 'test@example.com' });
  if (!user) { console.log('Jalankan "node seed.js" dulu'); process.exit(1); }

  // Bersihkan data dummy lama
  const old = await Device.find({ name: 'ESP32-DUMMY' });
  const oldIds = old.map((d) => d._id);
  await SensorReading.deleteMany({ device: { $in: oldIds } });
  await AudioRecording.deleteMany({ device: { $in: oldIds } });
  await Device.deleteMany({ _id: { $in: oldIds } });

  const apiary = await Apiary.create({ user: user._id, name: 'Kebun Dummy', location: 'Bandung' });
  const hive = await Hive.create({ user: user._id, apiary: apiary._id, name: 'Sarang Dummy 1' });

  const key = crypto.randomBytes(24).toString('hex');
  const device = await Device.create({
    user: user._id, hive: hive._id, name: 'ESP32-DUMMY', keyHash: hashKey(key),
  });

  // Data sensor: 7 hari, tiap 30 menit
  const DAYS = 7, STEP_MIN = 30;
  const start = Date.now() - DAYS * 24 * 3600 * 1000;
  const readings = [];
  let weight = 40;

  for (let t = 0; t < DAYS * 24 * 60 / STEP_MIN; t++) {
    const time = new Date(start + t * STEP_MIN * 60 * 1000);
    const hour = time.getHours();
    const day = Math.floor(t / (24 * 60 / STEP_MIN));

    weight += rand(0, 0.03);                         // naik pelan (madu bertambah)
    if (day === 4 && hour === 11 && time.getMinutes() === 0) weight -= 3; // swarming

    readings.push({
      hive: hive._id, device: device._id,
      temperature: +(34.5 + Math.sin((hour / 24) * 2 * Math.PI) * 1.2 + rand(-0.4, 0.4)).toFixed(1),
      humidity: +(62 + Math.cos((hour / 24) * 2 * Math.PI) * 6 + rand(-2, 2)).toFixed(1),
      weight: +weight.toFixed(2),
      recordedAt: time,
    });
  }
  await SensorReading.insertMany(readings);

  // Hasil deteksi suara: tiap 6 jam
  const labels = ['healthy', 'healthy', 'healthy', 'stressed', 'swarming', 'queenless'];
  const audios = [];
  for (let t = 0; t < DAYS * 4; t++) {
    const isLast = t === DAYS * 4 - 1;
    audios.push({
      hive: hive._id, device: device._id,
      filePath: 'uploads/dummy.wav', durationSec: 10, status: 'done',
      label: isLast ? 'swarming' : labels[Math.floor(Math.random() * labels.length)],
      confidence: +rand(0.7, 0.98).toFixed(2),
      recordedAt: new Date(start + t * 6 * 3600 * 1000),
    });
  }
  await AudioRecording.insertMany(audios);

  console.log(`Selesai: ${readings.length} data sensor, ${audios.length} hasil suara`);
  console.log('Hive ID    :', hive._id.toString());
  console.log('Device key :', key);
  process.exit();
})();