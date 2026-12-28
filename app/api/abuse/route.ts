import { NextRequest, NextResponse } from 'next/server';
import { addReport, locked } from '@/lib/domains';

const terakhir = new Map<string, number>();

export async function POST(req: NextRequest) {
  const ip = req.headers.get('cf-connecting-ip') || 'lokal';
  if (Date.now() - (terakhir.get(ip) || 0) < 60_000) {
    return NextResponse.json({ error: 'Tunggu 1 menit sebelum melapor lagi.' }, { status: 429 });
  }
  const body = await req.json().catch(() => ({}));
  const host = String(body.host ?? '').trim().slice(0, 100);
  const pesan = String(body.pesan ?? '').trim().slice(0, 500);
  if (!host || !pesan) return NextResponse.json({ error: 'Isi alamat dan keterangan.' }, { status: 400 });
  terakhir.set(ip, Date.now());
  await locked(async () => addReport(host, pesan));
  return NextResponse.json({ ok: true });
}
