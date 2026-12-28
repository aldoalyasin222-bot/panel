import fs from 'node:fs';
import path from 'node:path';

// Nama subdomain yang langsung ditolak untuk user biasa
export const NAMA_TIPU = /dana|gopay|shopeepay|whatsapp|paypal|login|verif|klaim|hadiah|(^|[-\d])(ovo|bri|bca)([-\d]|$)/;
export const AMBANG = 6;

const BRAND = /\b(dana|ovo|gopay|shopeepay|bri|bca|mandiri|whatsapp|paypal|facebook|instagram|google)\b/i;
const INPUT_RAHASIA = /<input[^>]*(type=["']?password|(name|id|placeholder)=["'][^"']*(pin|otp|cvv|password|sandi|kartu)\b)/i;
const INPUT_PIN = /<input[^>]*(name|id|placeholder)=["'][^"']*\b(pin|otp|cvv|kartu)\b/i;
const PENAMPUNG = /api\.telegram\.org\/bot|discord(app)?\.com\/api\/webhooks|<form[^>]*action=["']https?:\/\//i;
const DESAKAN = /akun anda (akan )?di ?blokir|verifikasi dalam 24 jam|klaim (saldo|hadiah)/i;

function kumpulkan(dir: string, isi: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (isi.length >= 200) break;
    const p = path.join(dir, e.name);
    // Symlink bukan file/folder biasa, jadi otomatis terlewat
    if (e.isDirectory() && !['node_modules', '.git', '.npm', 'venv'].includes(e.name)) kumpulkan(p, isi);
    else if (e.isFile() && /\.(html?|js|ts|jsx|tsx|py|php|ejs)$/i.test(e.name) && fs.statSync(p).size < 200_000) {
      isi.push(fs.readFileSync(p, 'utf8'));
    }
  }
  return isi;
}

export async function nilai(host: string, dir: string, port: number) {
  const bagian = fs.existsSync(dir) ? kumpulkan(dir) : [];
  try {
    const res = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(5000) });
    bagian.push((await res.text()).slice(0, 200_000));
  } catch {}
  const teks = bagian.join('\n');

  let skor = 0;
  const alasan: string[] = [];
  const tambah = (poin: number, ket: string) => { skor += poin; alasan.push(ket); };
  const brand = BRAND.test(teks);
  const input = INPUT_RAHASIA.test(teks);
  if (NAMA_TIPU.test(host.split('.')[0])) tambah(2, 'nama mencurigakan');
  if (brand) tambah(2, 'menyebut brand lain');
  if (input) tambah(2, 'form password/PIN/OTP');
  if (brand && INPUT_PIN.test(teks)) tambah(2, 'brand + minta PIN/OTP/kartu');
  // Bot Telegram/Discord biasa itu wajar; hanya dihitung kalau ada form rahasia
  if (input && PENAMPUNG.test(teks)) tambah(3, 'data dikirim ke luar');
  if (DESAKAN.test(teks)) tambah(1, 'kalimat desakan');
  return { skor, alasan: alasan.join(', ') };
}
