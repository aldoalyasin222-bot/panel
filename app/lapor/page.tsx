'use client';

import React, { useState } from 'react';

const input = 'w-full p-3 rounded bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 text-xs';

export default function LaporPage() {
  const [host, setHost] = useState('');
  const [pesan, setPesan] = useState('');
  const [status, setStatus] = useState('');

  async function kirim() {
    const res = await fetch('/api/abuse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ host, pesan }),
    });
    setStatus(res.ok ? 'Laporan terkirim, terima kasih.' : (await res.json()).error);
  }

  return (
    <main className="max-w-md mx-auto p-5 space-y-3">
      <h1 className="text-lg font-bold">Laporkan penyalahgunaan</h1>
      <input className={input} placeholder="Alamat situs, mis. contoh.domain.com" value={host} onChange={(e) => setHost(e.target.value)} />
      <textarea className={input} rows={4} placeholder="Apa yang terjadi?" value={pesan} onChange={(e) => setPesan(e.target.value)} />
      <button onClick={kirim} className="h-9 px-4 rounded bg-zinc-900 text-white text-xs">Kirim laporan</button>
      {status && <p className="text-xs" role="status">{status}</p>}
    </main>
  );
}
