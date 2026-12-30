'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';

interface Data { domains: string[]; records: { host: string; held?: string }[]; adminOnly: string[]; cnameTarget: string; limits: Record<string, number> | null; reports: { waktu: string; host: string; pesan: string }[]; hasApi: boolean; hasConnector: boolean; registrationOpen: boolean }

const box = 'bg-zinc-50 dark:bg-zinc-900/40 border border-zinc-200 dark:border-zinc-800 rounded-lg p-4 space-y-3';
const input = 'w-full min-w-0 h-9 px-3 rounded bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 text-xs';
const button = 'h-9 px-4 rounded bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium disabled:opacity-50';

export default function DomainPanel({ serverId, manage = false }: { serverId: string; manage?: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [form, setForm] = useState({ apiToken: '', connectorToken: '', newDomain: '', label: '', domain: '', custom: '' });
  const [batas, setBatas] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    apiFetch<Data>(`/api/domains?serverId=${encodeURIComponent(serverId)}`).then(setData).catch((e) => setMsg(e.message));
  }, [serverId]);
  useEffect(load, [load]);

  async function send(body: Record<string, string>) {
    setBusy(true);
    setMsg('Memproses...');
    try {
      await apiFetch('/api/domains', { method: 'POST', body: JSON.stringify(body) });
      setMsg('Berhasil.');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Gagal.');
    }
    setBusy(false);
    load();
  }

  const field = (key: keyof typeof form, placeholder: string, type = 'text') => (
    <input className={input} type={type} placeholder={placeholder} value={form[key]} autoComplete="off"
      onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
  );
  const domain = form.domain || data?.domains[0] || '';

  return (
    <div className="space-y-4">
      {msg && <p className="text-xs" role="status">{msg}</p>}
      {manage && (
        <>
          <div className={box}>
            <h3 className="text-xs font-semibold">Pendaftaran: {data?.registrationOpen ? 'DIBUKA' : 'DITUTUP'}</h3>
            <div className="flex gap-2">
              <button className={button} disabled={busy || !data}
                onClick={() => send({ action: 'registration', open: String(!data?.registrationOpen) })}>
                {data?.registrationOpen ? 'Tutup pendaftaran' : 'Buka pendaftaran'}
              </button>
              <button className={button} disabled={busy} onClick={() => send({ action: 'clean' })}>Bersihkan sekarang</button>
            </div>
            <p className="text-xs text-zinc-500">Pembersihan otomatis berjalan tiap 24 jam.</p>
          </div>
          <div className={box}>
            <h3 className="text-xs font-semibold">Kunci Cloudflare</h3>
            {field('apiToken', data?.hasApi ? 'API Token (sudah tersimpan)' : 'API Token', 'password')}
            {field('connectorToken', data?.hasConnector ? 'Connector Token (sudah tersimpan)' : 'Connector Token', 'password')}
            <button className={button} disabled={busy}
              onClick={() => send({ action: 'keys', apiToken: form.apiToken, connectorToken: form.connectorToken })}>Simpan</button>
          </div>
          <div className={box}>
            <h3 className="text-xs font-semibold">Domain tersedia</h3>
            {data?.domains.map((d) => (
              <div key={d} className="flex justify-between text-xs">
                <span>{d}</span>
                <button disabled={busy} onClick={() => send({ action: 'adminOnly', domain: d, value: String(!data.adminOnly.includes(d)) })}>
                  {data.adminOnly.includes(d) ? 'Khusus admin' : 'Untuk semua'}
                </button>
                <button disabled={busy} onClick={() => send({ action: 'enableCustom', domain: d })}>
                  {data.cnameTarget === `cname.${d}` ? 'Custom aktif' : 'Pakai untuk custom'}
                </button>
                <button className="text-red-500" disabled={busy} onClick={() => send({ action: 'removeDomain', domain: d })}>Hapus</button>
              </div>
            ))}
            {field('newDomain', 'nexrayy.web.id')}
            <div className="flex gap-2">
              <button className={button} disabled={busy} onClick={() => send({ action: 'addDomain', domain: form.newDomain })}>Tambah</button>
              <button className={button} disabled={busy} onClick={() => send({ action: 'sync' })}>Sinkronkan</button>
            </div>
          </div>
        </>
      )}
      {manage && data?.limits && (
        <div className={box}>
          <h3 className="text-xs font-semibold">Batas per server user (berlaku 24 jam)</h3>
          {[
            ['ramMb', 'RAM maksimal (MB)'],
            ['cpu', 'CPU maksimal (% satu inti)'],
            ['menit', 'Lama CPU tinggi sebelum dimatikan (menit)'],
            ['koneksi', 'Koneksi maksimal'],
            ['diskMb', 'Disk maksimal (MB)'],
          ].map(([key, label]) => (
            <label key={key} className="block text-xs space-y-1">
              <span>{label}</span>
              <input className={input} type="number" inputMode="numeric" value={batas[key] ?? String(data.limits![key])}
                onChange={(e) => setBatas({ ...batas, [key]: e.target.value })} />
            </label>
          ))}
          <button className={button} disabled={busy} onClick={() => send({ action: 'limits', ...batas })}>Simpan batas</button>
        </div>
      )}
      {manage && !!data?.reports.length && (
        <div className={box}>
          <h3 className="text-xs font-semibold">Laporan penyalahgunaan</h3>
          {data.reports.map((r) => (
            <p key={r.waktu} className="text-xs break-all">{r.waktu.slice(0, 16)} · <b>{r.host}</b> · {r.pesan}</p>
          ))}
        </div>
      )}
      <div className={box}>
        <h3 className="text-xs font-semibold">{serverId === 'panel' ? 'Domain untuk panel' : 'Domain server'}</h3>
        {data?.records.map((r) => (
          <div key={r.host} className="flex justify-between gap-2 text-xs">
            <a className="underline break-all" href={`https://${r.host}`} target="_blank" rel="noreferrer">{r.host}</a>
            {r.held && <span className="text-amber-500">Ditahan. {r.held}</span>}
            {manage && (
              <button disabled={busy} onClick={() => send({ action: r.held ? 'unhold' : 'hold', host: r.host })}>
                {r.held ? 'Aktifkan' : 'Matikan'}
              </button>
            )}
            <button className="text-red-500" disabled={busy} onClick={() => send({ action: 'release', host: r.host })}>Hapus</button>
          </div>
        ))}
        {data && !data.domains.length ? (
          <p className="text-xs text-zinc-500">Belum ada domain dari admin.</p>
        ) : (
          <>
            <div className="flex gap-2">
              {field('label', 'awalan, mis. 124')}
              <select className={input} value={domain} onChange={(e) => setForm({ ...form, domain: e.target.value })}>
                {data?.domains.map((d) => <option key={d} value={d}>.{d}</option>)}
              </select>
            </div>
            <button className={button} disabled={busy || !form.label}
              onClick={() => send({ action: 'claim', serverId, label: form.label, domain })}>Pasang domain</button>
          </>
        )}
      </div>
      {serverId !== 'panel' && data?.cnameTarget && (
        <div className={box}>
          <h3 className="text-xs font-semibold">Pakai domain sendiri</h3>
          <p className="text-xs text-zinc-500 break-all">
            1. Di DNS domain Anda, buat record CNAME, mis. nama <b>www</b>, target <b>{data.cnameTarget}</b>.
            2. Isi alamat lengkapnya di bawah. HTTPS aktif dalam beberapa menit.
          </p>
          {field('custom', 'www.domainku.com')}
          <button className={button} disabled={busy || !form.custom}
            onClick={() => send({ action: 'claimCustom', serverId, domain: form.custom })}>Hubungkan</button>
        </div>
      )}
    </div>
  );
}
