/**
 * Dummy Data Seeder – mengisi data simulasi sensor & audio AI pada hive baru.
 *
 * Setiap hive mendapat profil acak yang berbeda sehingga dashboard terlihat
 * bervariasi (suhu, berat, kelembapan, label AI berbeda-beda).
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Device = require('../models/Device');
const SensorReading = require('../models/SensorReading');
const AudioRecording = require('../models/AudioRecording');

// ---- Profil simulasi (5 varian) ---- //

const PROFILES = [
  {
    name: 'healthy_productive',
    tempBase: 34.5, tempAmp: 1.8,
    humBase: 55, humAmp: 5,
    weightBase: 28, weightTrend: 0.08,
    labels: ['healthy', 'healthy', 'healthy'],
    confRange: [0.88, 0.97],
  },
  {
    name: 'heat_stressed',
    tempBase: 38.5, tempAmp: 2.5,
    humBase: 42, humAmp: 4,
    weightBase: 24, weightTrend: -0.03,
    labels: ['stressed', 'stressed', 'healthy'],
    confRange: [0.72, 0.91],
  },
  {
    name: 'swarming_risk',
    tempBase: 36.0, tempAmp: 1.2,
    humBase: 60, humAmp: 6,
    weightBase: 32, weightTrend: -0.25,
    labels: ['swarming', 'swarming', 'stressed'],
    confRange: [0.65, 0.85],
  },
  {
    name: 'queenless_weak',
    tempBase: 32.0, tempAmp: 2.0,
    humBase: 68, humAmp: 7,
    weightBase: 18, weightTrend: -0.05,
    labels: ['queenless', 'queenless', 'stressed'],
    confRange: [0.60, 0.82],
  },
  {
    name: 'high_humidity',
    tempBase: 33.5, tempAmp: 1.5,
    humBase: 78, humAmp: 4,
    weightBase: 26, weightTrend: 0.02,
    labels: ['healthy', 'stressed', 'healthy'],
    confRange: [0.75, 0.93],
  },
];

// ---- Helpers ---- //

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function pickProfile(hive, index) {
  // Prioritas berdasar queenStatus / status
  if (hive.queenStatus === 'queenless') return PROFILES[3];
  if (hive.status === 'weak') return PROFILES[1];
  // Fallback: round-robin berdasar index agar bervariasi
  return PROFILES[index % PROFILES.length];
}

/** Buat file WAV mini (PCM 16-bit mono) agar endpoint /audio/:id/file berfungsi */
function createMiniWav(filePath, freqHz) {
  const sampleRate = 8000;
  const durationSec = 2;
  const numSamples = sampleRate * durationSec;
  const dataSize = numSamples * 2; // 16-bit = 2 byte per sample

  const buf = Buffer.alloc(44 + dataSize);
  // RIFF header
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  // fmt chunk
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);  // PCM
  buf.writeUInt16LE(1, 22);  // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buf.writeUInt16LE(2, 32);  // block align
  buf.writeUInt16LE(16, 34); // bits per sample
  // data chunk
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const val = Math.sin(2 * Math.PI * freqHz * t) * 16000;
    buf.writeInt16LE(Math.round(val), 44 + i * 2);
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, buf);
}

const LABEL_FREQ = {
  healthy: 440,
  stressed: 320,
  swarming: 550,
  queenless: 260,
};

// ---- Main Seeder ---- //

/**
 * Isi data simulasi untuk satu hive.
 * @param {Object} hive – dokumen Mongoose Hive
 * @param {Object} [opts]
 * @param {boolean} [opts.force] – timpa meski sudah ada data
 * @param {number}  [opts.index] – nomor urut hive (untuk variasi profil)
 * @returns {Promise<{profile: string, readings: number, audios: number}>}
 */
async function seedHiveDummy(hive, { force = false, index = 0 } = {}) {
  // Cek apakah sudah ada data (skip kecuali force)
  if (!force) {
    const existing = await SensorReading.countDocuments({ hive: hive._id });
    if (existing > 0) return { profile: 'skipped', readings: 0, audios: 0 };
  }

  const profile = pickProfile(hive, index);

  // Pastikan ada device – buat dummy jika belum ada
  let device = await Device.findOne({ hive: hive._id });
  if (!device) {
    const rawKey = crypto.randomBytes(16).toString('hex');
    const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');
    device = await Device.create({
      user: hive.user,
      hive: hive._id,
      name: `ESP32-SIM-${hive.name.replace(/\s+/g, '').slice(0, 6).toUpperCase()}`,
      keyHash,
      lastSeenAt: new Date(),
    });
  }

  const now = Date.now();
  const HOUR = 3600_000;

  // ---- Sensor readings: 72 titik (3 hari, per jam) ----
  const sensorDocs = [];
  for (let h = 71; h >= 0; h--) {
    const t = new Date(now - h * HOUR);
    const hourOfDay = t.getHours();
    // Pola diurnal: lebih hangat siang, lebih dingin malam
    const diurnal = Math.sin(((hourOfDay - 6) / 24) * 2 * Math.PI);
    const temp = +(profile.tempBase + diurnal * profile.tempAmp + rand(-0.3, 0.3)).toFixed(1);
    const outsideTemp = +(27.5 + diurnal * 4.5 + rand(-0.4, 0.4)).toFixed(1);
    const humidity = +(profile.humBase - diurnal * profile.humAmp + rand(-1, 1)).toFixed(1);
    const weight = +(profile.weightBase + (71 - h) * profile.weightTrend + rand(-0.1, 0.1)).toFixed(2);

    sensorDocs.push({
      hive: hive._id,
      device: device._id,
      temperature: temp,
      outsideTemperature: outsideTemp,
      humidity,
      weight,
      recordedAt: t,
    });
  }
  await SensorReading.insertMany(sensorDocs);

  // ---- Audio deteksi: 12 rekaman (setiap 6 jam) ----
  const audioDocs = [];
  for (let a = 11; a >= 0; a--) {
    const t = new Date(now - a * 6 * HOUR);
    const label = profile.labels[a % profile.labels.length];
    const confidence = +rand(profile.confRange[0], profile.confRange[1]).toFixed(2);

    const fileName = `sim-${hive._id}-${Date.now()}-${a}.wav`;
    const filePath = path.join('uploads', fileName);
    createMiniWav(filePath, LABEL_FREQ[label] || 440);

    audioDocs.push({
      hive: hive._id,
      device: device._id,
      filePath,
      durationSec: 2,
      status: 'done',
      label,
      confidence,
      recordedAt: t,
    });
  }
  await AudioRecording.insertMany(audioDocs);

  return { profile: profile.name, readings: sensorDocs.length, audios: audioDocs.length };
}

module.exports = { seedHiveDummy };
