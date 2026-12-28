import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DATA_ROOT, SERVERS_ROOT, listAllServers, listAllUsers, updateServerRecord } from './db';
import { stopServerProcess } from './processes';
import { BATAS_AWAL, readStore, scanSites } from './domains';

const SELANG = 30; // detik
const BERBAHAYA = /xmrig|minerd|cpuminer|nbminer|stratum\+|cryptonight|nanopool|minexmr|slowloris|mhddos|goldeneye|hping3/i;

const ticks = new Map<string, number>(); // pid -> waktu CPU terakhir
const panas = new Map<string, number>(); // server -> detik CPU tinggi
let putaran = 0;

const baca = (f: string) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const tautan = (f: string) => { try { return fs.readlinkSync(f); } catch { return ''; } };

async function tindak(id: string, alasan: string) {
  panas.delete(id);
  await updateServerRecord(id, { autoRestart: false, description: `⛔ Dimatikan otomatis: ${alasan}`.slice(0, 160) });
  await stopServerProcess(id, true);
  fs.appendFileSync(path.join(DATA_ROOT, 'guard.log'), `${new Date().toISOString()} ${id} ${alasan}\n`);
}

async function periksa() {
  putaran++;
  const batas = { ...BATAS_AWAL, ...readStore().limits };
  if (putaran % 10 === 1) await scanSites().catch(console.error); // cek phishing tiap 5 menit
  const admin = new Set(listAllUsers().filter((u) => u.role === 'admin').map((u) => u.id));
  const pids = fs.readdirSync('/proc').filter((p) => /^\d+$/.test(p));
  const info = pids.map((pid) => ({
    pid,
    cwd: tautan(`/proc/${pid}/cwd`),
    uid: Number(/^Uid:\s+(\d+)/m.exec(baca(`/proc/${pid}/status`))?.[1]),
  }));
  const hidup = new Set(pids);
  for (const pid of ticks.keys()) if (!hidup.has(pid)) ticks.delete(pid);

  for (const srv of listAllServers()) {
    if (admin.has(srv.ownerId)) continue;
    const dir = path.join(SERVERS_ROOT, srv.id);
    const milik = info.filter((p) => p.cwd === dir || p.cwd.startsWith(dir + path.sep) || p.uid === 20000 + srv.port);
    if (!milik.length) { panas.delete(srv.id); continue; }

    let cpu = 0, koneksi = 0, cocok = '';
    for (const { pid } of milik) {
      const perintah = baca(`/proc/${pid}/cmdline`).replace(/\0/g, ' ');
      cocok ||= BERBAHAYA.exec(perintah)?.[0] || '';
      const kolom = baca(`/proc/${pid}/stat`).split(') ').pop()!.split(' ');
      const total = Number(kolom[11]) + Number(kolom[12]) || 0;
      cpu += (total - (ticks.get(pid) ?? total)) / SELANG; // 100 tick = 1 detik
      ticks.set(pid, total);
      try {
        for (const fd of fs.readdirSync(`/proc/${pid}/fd`)) {
          if (tautan(`/proc/${pid}/fd/${fd}`).startsWith('socket:')) koneksi++;
        }
      } catch {}
    }
    const lama = cpu >= batas.cpu ? (panas.get(srv.id) || 0) + SELANG : 0;
    panas.set(srv.id, lama);

    let disk = 0;
    if (putaran % 10 === 0) { // cek disk tiap 5 menit
      const hasil = await promisify(execFile)('du', ['-sm', dir]).catch(() => null);
      disk = Number(hasil?.stdout.split('\t')[0]) || 0;
    }

    if (cocok) await tindak(srv.id, `terdeteksi ${cocok}`);
    else if (koneksi > batas.koneksi) await tindak(srv.id, `${koneksi} koneksi sekaligus (dugaan DDoS)`);
    else if (lama >= batas.menit * 60) await tindak(srv.id, `CPU di atas ${batas.cpu}% selama ${batas.menit} menit`);
    else if (disk > batas.diskMb) await tindak(srv.id, `disk ${disk} MB melebihi ${batas.diskMb} MB`);
  }
}

export function startGuard() {
  let sibuk = false;
  setInterval(() => {
    if (sibuk) return;
    sibuk = true;
    periksa().catch(console.error).finally(() => { sibuk = false; });
  }, SELANG * 1000).unref();
}
