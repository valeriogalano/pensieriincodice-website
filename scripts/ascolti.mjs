// Aggiorna data/ascolti.json con i download OP3 dei mesi indicati (default: quelli mancanti, fino al mese scorso).
// Uso: OP3_TOKEN=... node scripts/ascolti.mjs [AAAA-MM ...]
import { readFileSync, writeFileSync } from 'node:fs';

const SHOW = '366e59ef75ff4c63871b9cca4c1fe9a4';
const FILE = new URL('../data/ascolti.json', import.meta.url);

const shiftMonth = (month, by) => {
  const [year, m] = month.split('-').map(Number);
  return new Date(Date.UTC(year, m - 1 + by, 1)).toISOString().slice(0, 7);
};

async function op3Downloads(month) {
  let total = 0;
  let continuationToken;
  do {
    const query = new URLSearchParams({
      start: month,
      end: shiftMonth(month, 1),
      format: 'json-o',
      limit: '20000',
      ...(continuationToken && { continuationToken }),
    });
    const response = await fetch(`https://op3.dev/api/1/downloads/show/${SHOW}?${query}`, {
      headers: { Authorization: `Bearer ${process.env.OP3_TOKEN}` },
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) throw new Error(`OP3 ${month}: HTTP ${response.status}`);
    const page = await response.json();
    total += page.rows.length;
    continuationToken = page.continuationToken;
  } while (continuationToken);
  // Zero download in un mese intero è un guasto, non un dato da pubblicare.
  if (total === 0) throw new Error(`OP3 ${month}: nessun download`);
  return total;
}

if (!process.env.OP3_TOKEN) throw new Error('OP3_TOKEN mancante');

const currentMonth = new Date().toISOString().slice(0, 7);
const data = JSON.parse(readFileSync(FILE, 'utf8'));
const months = process.argv.slice(2);
if (months.length === 0) {
  const latest = data.at(-1)?.mese ?? shiftMonth(currentMonth, -2);
  for (let month = shiftMonth(latest, 1); month < currentMonth; month = shiftMonth(month, 1)) months.push(month);
}

for (const month of months) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month >= currentMonth) {
    throw new Error(`Mese non valido o non ancora concluso: ${month}`);
  }
  const op3 = await op3Downloads(month);
  const row = data.find(({ mese }) => mese === month);
  if (row) row.op3 = op3;
  else data.push({ mese: month, op3, spotify: null, youtube: null });
  console.log(month, op3);
}

data.sort((a, b) => a.mese.localeCompare(b.mese));
writeFileSync(FILE, `${JSON.stringify(data, null, 2)}\n`);
