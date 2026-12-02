const fs = require('fs');
const path = require('path');

const LABELS = ['healthy', 'stressed', 'swarming', 'queenless'];

// Mengirim file audio ke layanan ML (Python). Kalau ML_URL belum diisi, hasilnya null (status pending).
exports.classify = async (filePath) => {
  const url = process.env.ML_URL; // contoh: http://127.0.0.1:8000/predict
  if (!url) return null;

  const form = new FormData(); // bawaan Node 18+
  form.append('audio', new Blob([fs.readFileSync(filePath)]), path.basename(filePath));

  const res = await fetch(url, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`ML service error ${res.status}`);

  const { label, confidence } = await res.json(); // harapan: {"label":"swarming","confidence":0.91}
  if (!LABELS.includes(label)) throw new Error(`Label tidak dikenal: ${label}`);
  return { label, confidence };
};

exports.LABELS = LABELS;