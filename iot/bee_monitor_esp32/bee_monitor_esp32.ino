/*
 * Bee Monitor IoT - Firmware ESP32
 * Menghubungkan sensor suhu & kelembapan (SHT31/SHT30) dan berat (Load Cell HX711)
 * langsung ke backend beehive-api (POST /api/v1/iot/readings).
 *
 * Library yang perlu di-install di Arduino IDE (Library Manager):
 * 1. Adafruit SHT31 Library (by Adafruit) -> otomatis ikut Adafruit BusIO
 * 2. HX711 Arduino Library (by Bogdan Necula)
 *
 * Wiring default ESP32:
 * - SHT31/SHT30 (I2C) : SDA -> GPIO 21, SCL -> GPIO 22, VCC -> 3.3V, GND -> GND
 * - HX711 Load Cell   : DT  -> GPIO 18, SCK -> GPIO 19, VCC -> 3.3V/5V, GND -> GND
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <Adafruit_SHT31.h>
#include <HX711.h>

// ===================== KONFIGURASI WAJIB DIISI =====================
const char* WIFI_SSID     = "NAMA_WIFI_KAMU";
const char* WIFI_PASSWORD = "PASSWORD_WIFI_KAMU";

// Ganti IP di bawah dengan IPv4 PC server (cek dengan perintah `ipconfig`)
const char* SERVER_URL    = "http://192.168.1.5:3000/api/v1/iot/readings";

// Salin Device Key dari aplikasi Flutter (Menu Kelola -> + IoT)
const char* DEVICE_KEY    = "PASTE_DEVICE_KEY_DARI_APP";
// ===================================================================

// Ubah ke false jika ingin mengetes koneksi ESP32 -> backend tanpa sensor terpasang
#define USE_REAL_SENSORS true
// Ubah ke true jika sensor berat (HX711) sudah dipasang
#define USE_WEIGHT_SENSOR true

// Pin Hardware
const int PIN_I2C_SDA   = 21;
const int PIN_I2C_SCL   = 22;
const int PIN_HX711_DT  = 18;
const int PIN_HX711_SCK = 19;

// Faktor kalibrasi Load Cell (sesuaikan setelah kalibrasi beban)
const float HX711_CALIBRATION_FACTOR = 2280.0;

// Interval kirim data (ms) -> 15 detik
const unsigned long SEND_INTERVAL_MS = 15000;

Adafruit_SHT31 sht31 = Adafruit_SHT31();
Adafruit_SHT31 shtOut = Adafruit_SHT31(); // sensor ke-2 untuk suhu luar (alamat 0x45)
HX711 scale;

enum ShtMode { SHT_NONE, SHT_3X, SHT_4X, SHT_20 };
ShtMode shtMode = SHT_NONE;
bool shtOutReady = false;
unsigned long lastSendAt = 0;

void scanI2C() {
  Serial.println("Memindai perangkat I2C...");
  int found = 0;
  for (byte addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      Serial.printf(" - I2C ditemukan di alamat 0x%02X\n", addr);
      found++;
    }
  }
  if (found == 0) {
    Serial.println(" - Tidak ada perangkat I2C! Cek kabel SDA(GPIO 21), SCL(GPIO 22), VCC(3.3V), GND.");
  }
}

bool readSht31Raw(byte addr, float& temp, float& hum) {
  // Coba perintah No-Clock-Stretching (0x2400) lalu Clock-Stretching (0x2C06)
  const byte cmds[2][2] = { {0x24, 0x00}, {0x2C, 0x06} };
  for (int c = 0; c < 2; c++) {
    Wire.beginTransmission(addr);
    Wire.write(cmds[c][0]);
    Wire.write(cmds[c][1]);
    byte err = Wire.endTransmission();
    if (err != 0) {
      Serial.printf("[SHT31] cmd 0x%02X%02X endTransmission err=%d\n", cmds[c][0], cmds[c][1], err);
      continue;
    }
    delay(30);
    int n = Wire.requestFrom((int)addr, 6);
    if (n < 6) {
      Serial.printf("[SHT31] requestFrom dapat %d byte\n", n);
      continue;
    }

    byte b[6];
    for (int i = 0; i < 6; i++) b[i] = Wire.read();
    Serial.printf("[SHT31] raw bytes: %02X %02X %02X %02X %02X %02X\n",
                  b[0], b[1], b[2], b[3], b[4], b[5]);

    uint16_t rawT = ((uint16_t)b[0] << 8) | b[1];
    uint16_t rawH = ((uint16_t)b[3] << 8) | b[4];
    if ((rawT == 0x0000 && rawH == 0xFFFF) || (rawT == 0xFFFF && rawH == 0xFFFF)) {
      continue;
    }

    temp = -45.0f + 175.0f * (rawT / 65535.0f);
    hum  = 100.0f * (rawH / 65535.0f);
    if (hum < 0) hum = 0;
    if (hum > 100) hum = 100;
    return true;
  }
  return false;
}

bool readSht40(float& temp, float& hum) {
  Wire.beginTransmission(0x44);
  Wire.write(0xFD); // perintah ukur presisi tinggi SHT4x
  if (Wire.endTransmission() != 0) return false;
  delay(15);
  if (Wire.requestFrom(0x44, 6) < 6) return false;

  uint16_t rawT = ((uint16_t)Wire.read() << 8) | Wire.read();
  Wire.read(); // CRC T
  uint16_t rawH = ((uint16_t)Wire.read() << 8) | Wire.read();
  Wire.read(); // CRC H

  temp = -45.0f + 175.0f * (rawT / 65535.0f);
  hum  = -6.0f + 125.0f * (rawH / 65535.0f);
  if (hum < 0) hum = 0;
  if (hum > 100) hum = 100;
  return true;
}

bool readSht20(float& temp, float& hum) {
  auto readCmd = [](byte cmd, uint16_t& raw) -> bool {
    Wire.beginTransmission(0x40);
    Wire.write(cmd);
    if (Wire.endTransmission() != 0) return false;
    delay(85);
    if (Wire.requestFrom(0x40, 2) < 2) return false;
    raw = ((uint16_t)Wire.read() << 8) | Wire.read();
    raw &= 0xFFFC;
    return true;
  };

  uint16_t rawT = 0, rawH = 0;
  if (!readCmd(0xF3, rawT) || !readCmd(0xF5, rawH)) return false;
  temp = -46.85f + 175.72f * (rawT / 65536.0f);
  hum  = -6.0f + 125.0f * (rawH / 65536.0f);
  return true;
}

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;

  Serial.print("Menghubungkan ke WiFi ");
  Serial.print(WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  int tries = 0;
  while (WiFi.status() != WL_CONNECTED && tries < 30) {
    delay(500);
    Serial.print(".");
    tries++;
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("WiFi terhubung! IP ESP32: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("Gagal terhubung ke WiFi, akan dicoba lagi...");
  }
}

void setup() {
  Serial.begin(115200);
  delay(500);
  Serial.println("\n=== Bee Monitor ESP32 ===");

  connectWiFi();

#if USE_REAL_SENSORS
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  Wire.setClock(50000);
  scanI2C();

  if (sht31.begin(0x44)) {
    Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
    Wire.setClock(50000);
    delay(50);
    float testT = sht31.readTemperature();
    float testH = sht31.readHumidity();
    if (!isnan(testT) && !isnan(testH)) {
      shtMode = SHT_3X;
      Serial.printf("Sensor SHT31 aktif (0x44) -> %.1f C, %.1f%%\n", testT, testH);
    } else if (readSht31Raw(0x44, testT, testH)) {
      shtMode = SHT_3X;
      Serial.printf("Sensor SHT31 (raw) aktif (0x44) -> %.1f C, %.1f%%\n", testT, testH);
    } else {
      shtMode = SHT_3X; // tetap coba baca di loop agar log diagnostik terlihat
      Serial.println("PERINGATAN: Perangkat 0x44 ditemukan tapi gagal baca awal.");
    }
  if (sht31.begin(0x45)) {
    if (shtMode == SHT_NONE) {
      shtMode = SHT_3X;
      Serial.println("Sensor SHT30/SHT31 aktif (0x45).");
    } else if (shtOut.begin(0x45)) {
      shtOutReady = true;
      Serial.println("Sensor Suhu Luar SHT31 ke-2 aktif (0x45).");
    }
  } else if (shtMode == SHT_NONE) {
    Wire.beginTransmission(0x40);
    if (Wire.endTransmission() == 0) {
      shtMode = SHT_20;
      Serial.println("Sensor SHT20 aktif (0x40).");
    } else {
      Serial.println("PERINGATAN: Sensor SHT30/SHT31/SHT20 tidak ditemukan!");
    }
  }

#if USE_WEIGHT_SENSOR
  scale.begin(PIN_HX711_DT, PIN_HX711_SCK);
  if (scale.wait_ready_timeout(2000)) {
    scale.set_scale(HX711_CALIBRATION_FACTOR);
    delay(200);
    scale.tare();
    Serial.println("Sensor berat HX711 siap (tare selesai).");
  } else {
    Serial.println("PERINGATAN: HX711 tidak merespons! Cek kabel DT(GPIO 18), SCK(GPIO 19), VCC(3.3V), GND.");
  }
#endif
#endif
}

bool sendReading(float temperature, float outsideTemperature, float humidity, float weightKg) {
  if (WiFi.status() != WL_CONNECTED) {
    connectWiFi();
    if (WiFi.status() != WL_CONNECTED) return false;
  }

  HTTPClient http;
  http.begin(SERVER_URL);
  http.setTimeout(10000);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-device-key", DEVICE_KEY);

  String payload = "{";
  bool hasField = false;

  if (!isnan(temperature)) {
    payload += "\"temperature\":" + String(temperature, 1);
    hasField = true;
  }
  if (!isnan(outsideTemperature)) {
    if (hasField) payload += ",";
    payload += "\"outsideTemperature\":" + String(outsideTemperature, 1);
    hasField = true;
  }
  if (!isnan(humidity)) {
    if (hasField) payload += ",";
    payload += "\"humidity\":" + String(humidity, 1);
    hasField = true;
  }
  if (!isnan(weightKg)) {
    if (hasField) payload += ",";
    payload += "\"weight\":" + String(weightKg, 2);
    hasField = true;
  }
  payload += "}";

  if (!hasField) {
    Serial.println("Tidak ada data sensor valid untuk dikirim.");
    http.end();
    return false;
  }

  Serial.println("Mengirim: " + payload);
  int httpCode = http.POST(payload);
  String response = http.getString();
  http.end();

  Serial.printf("HTTP %d -> %s\n", httpCode, response.c_str());
  return httpCode >= 200 && httpCode < 300;
}

void loop() {
  unsigned long now = millis();
  if (now - lastSendAt < SEND_INTERVAL_MS && lastSendAt != 0) {
    delay(200);
    return;
  }
  lastSendAt = now;

  float temp = NAN;
  float outTemp = NAN;
  float hum  = NAN;
  float weight = NAN;

#if USE_REAL_SENSORS
  if (shtMode == SHT_3X) {
    temp = sht31.readTemperature();
    hum  = sht31.readHumidity();
    if (isnan(temp) || isnan(hum)) {
      readSht31Raw(0x44, temp, hum);
    }
  } else if (shtMode == SHT_4X) {
    readSht40(temp, hum);
  } else if (shtMode == SHT_20) {
    readSht20(temp, hum);
  }
  if (shtOutReady) {
    outTemp = shtOut.readTemperature();
    if (isnan(outTemp)) {
      float dummyH = NAN;
      readSht31Raw(0x45, outTemp, dummyH);
    }
  }
#if USE_WEIGHT_SENSOR
  if (scale.wait_ready_timeout(500)) {
    // Ubah gram -> kg jika kalibrasi dalam gram, atau sesuaikan HX711_CALIBRATION_FACTOR
    float rawGrams = scale.get_units(5);
    float rawKg = rawGrams / 1000.0;
    weight = rawKg < 0 ? 0.0 : rawKg;
    Serial.printf("[HX711] berat=%.2f kg (%.1f g)\n", weight, rawGrams);
  } else {
    Serial.println("[HX711] tidak siap / tidak terhubung.");
  }
#endif
#else
  // Mode uji koneksi tanpa sensor terpasang
  temp    = 34.5;
  outTemp = 28.5;
  hum     = 60.0;
  weight  = 25.0;
#endif

  sendReading(temp, outTemp, hum, weight);
}
