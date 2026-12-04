async function writeDeliveryStatus({ registry, targetType, number, ok }) {
  if (targetType !== 'contact' || !registry) return { ok: true, skipped: true };
  if (!number) return { ok: false, error: 'nomor tidak dikenal' };
  try {
    const res = await registry.writeDelivery([{ number, status: ok ? '✅' : '❌' }]);
    return { ok: true, missing: (res && res.missing) || [] };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
}

// Mengumpulkan kegagalan write-back agar bisa dilaporkan di ringkasan akhir.
function createDeliveryTracker({ registry, targetType }) {
  const failures = [];
  const missing = new Set();
  return {
    failures,
    missing,
    async write(number, ok) {
      const res = await writeDeliveryStatus({ registry, targetType, number, ok });
      if (!res.ok) failures.push({ number, error: res.error });
      for (const n of res.missing || []) missing.add(n);
      return res;
    }
  };
}

module.exports = { writeDeliveryStatus, createDeliveryTracker };
