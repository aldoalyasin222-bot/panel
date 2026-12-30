import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { AMBANG, NAMA_TIPU, nilai } from './phishing';
import { DATA_ROOT, SERVERS_ROOT, getServerById, listAllServers } from './db';

export interface Domain { name: string; zoneId: string; adminOnly?: boolean }
export const BATAS_AWAL = { ramMb: 1670, cpu: 50, menit: 10, koneksi: 500, diskMb: 2048 };
export type Limits = typeof BATAS_AWAL;
export interface Report { waktu: string; host: string; pesan: string }
export interface DomainRecord { host: string; domain: string; serverId: string; ownerId: string; dnsId: string; held?: string; approved?: string }
interface Store { apiToken: string; connectorToken: string; domains: Domain[]; records: DomainRecord[]; registrationOpen: boolean; reports: Report[]; limits: Limits; saasZone?: string }

const FILE = path.join(DATA_ROOT, 'domains.json');
const RESERVED = ['www', 'mail', 'ftp', 'ns1', 'ns2', 'admin', 'api', 'panel', 'cname', 'saas-origin'];
const MAX_PER_USER = 3;

export function readStore(): Store {
  const empty: Store = { apiToken: '', connectorToken: '', domains: [], records: [], registrationOpen: true, reports: [], limits: BATAS_AWAL };
  if (!fs.existsSync(FILE)) return empty;
  return { ...empty, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) };
}
function save(s: Store) {
  fs.mkdirSync(DATA_ROOT, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(s, null, 2), { mode: 0o600 });
}

// Semua perubahan dijalankan bergantian agar dua user tidak merebut nama yang sama
let queue: Promise<unknown> = Promise.resolve();
export function locked<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
}

async function cf<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const { apiToken } = readStore();
  if (!apiToken) throw new Error('API Token Cloudflare belum diisi admin.');
  const res = await fetch(`https://api.cloudflare.com/client/v4${url}`, {
    method,
    headers: { Authorization: `Bearer ${apiToken}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json();
  if (!data.success) throw new Error(`Cloudflare: ${data.errors?.[0]?.message || res.status}`);
  return data.result as T;
}

function tunnel() {
  const { connectorToken } = readStore();
  try {
    const t = JSON.parse(Buffer.from(connectorToken, 'base64').toString());
    if (t.a && t.t) return { account: String(t.a), id: String(t.t) };
  } catch {}
  throw new Error('Connector token belum diisi atau tidak valid.');
}

type Rule = { hostname?: string; service: string };

async function setRoute(host: string, port: number | null) {
  const { account, id } = tunnel();
  const url = `/accounts/${account}/cfd_tunnel/${id}/configurations`;
  const current = await cf<{ config?: { ingress?: Rule[] } & Record<string, unknown> }>(url);
  const config = current?.config || {};
  const all = config.ingress || [];
  const rules = all.filter((r) => r.hostname && r.hostname !== host);
  const fallback = all.find((r) => !r.hostname) || { service: 'http_status:404' };
  if (port) rules.push({ hostname: host, service: `http://localhost:${port}` });
  await cf(url, 'PUT', { config: { ...config, ingress: [...rules, fallback] } });
}

const panelPort = () => Number(process.env.PORT) || 3000;
const portOf = (serverId: string) => (serverId === 'panel' ? panelPort() : getServerById(serverId)?.port);

export async function saveKeys(apiToken: string, connectorToken: string) {
  const s = readStore();
  if (apiToken) s.apiToken = apiToken;
  // Terima token saja maupun perintah lengkap dari dashboard Cloudflare
  if (connectorToken) s.connectorToken = connectorToken.split(/\s+/).pop()!;
  save(s);
  if (!connectorToken) return;
  tunnel();
  const run = promisify(execFile);
  await run('pm2', ['delete', 'cf-tunnel']).catch(() => {});
  await run('pm2', ['start', 'cloudflared', '--name', 'cf-tunnel', '--interpreter', 'none', '--', 'tunnel', '--no-autoupdate', 'run'],
    { env: { ...process.env, TUNNEL_TOKEN: s.connectorToken } })
    .catch(() => { throw new Error('Token tersimpan, tapi connector gagal jalan. Pastikan cloudflared dan pm2 terpasang.'); });
  await run('pm2', ['save']).catch(() => {});
}

export async function addDomain(input: string) {
  const name = input.trim().toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name)) throw new Error('Nama domain tidak valid.');
  // Boleh domain utama atau subdomain (mis. app.domain.com) dari zona di akun Cloudflare
  const parts = name.split('.');
  let zones: { id: string; account: { id: string } }[] = [];
  for (let i = 0; i < parts.length - 1 && !zones.length; i++) {
    zones = await cf(`/zones?name=${parts.slice(i).join('.')}`);
  }
  if (!zones.length) throw new Error('Domain tidak ada di akun Cloudflare ini.');
  if (zones[0].account.id !== tunnel().account) throw new Error('Domain dan tunnel harus di akun Cloudflare yang sama.');
  const s = readStore();
  s.domains = [...s.domains.filter((d) => d.name !== name), { name, zoneId: zones[0].id }];
  save(s);
}

export function removeDomain(name: string) {
  const s = readStore();
  if (s.saasZone === name && s.records.some((r) => r.domain === 'custom')) throw new Error('Domain ini dipakai untuk custom domain user.');
  if (s.records.some((r) => r.domain === name)) throw new Error('Masih ada subdomain aktif di domain ini. Hapus dulu.');
  s.domains = s.domains.filter((d) => d.name !== name);
  save(s);
}

export async function claim(domain: string, labelInput: string, serverId: string, ownerId: string, isAdmin: boolean) {
  const s = readStore();
  const zone = s.domains.find((d) => d.name === domain);
  if (!zone || (!isAdmin && khususAdmin(zone))) throw new Error('Pilih domain yang tersedia.');
  const label = labelInput.trim().toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/.test(label)) throw new Error('Awalan hanya huruf, angka, dan "-" (maks. 32).');
  if (!isAdmin && RESERVED.includes(label)) throw new Error('Nama itu dicadangkan.');
  if (!isAdmin && s.records.filter((r) => r.ownerId === ownerId).length >= MAX_PER_USER)
    throw new Error(`Maksimal ${MAX_PER_USER} domain per user.`);
  if (!isAdmin && NAMA_TIPU.test(label)) throw new Error('Nama mengandung brand atau kata penipuan.');
  const host = `${label}.${domain}`;
  const taken = `${host} sudah dipakai, pilih nama lain.`;
  if (s.records.some((r) => r.host === host)) throw new Error(taken);
  if ((await cf<unknown[]>(`/zones/${zone.zoneId}/dns_records?name=${host}`)).length) throw new Error(taken);
  const port = portOf(serverId);
  if (!port) throw new Error('Server tidak ditemukan.');
  const dns = await cf<{ id: string }>(`/zones/${zone.zoneId}/dns_records`, 'POST', {
    type: 'CNAME', name: host, content: `${tunnel().id}.cfargotunnel.com`, proxied: true,
  });
  try {
    await setRoute(host, port);
  } catch (err) {
    await cf(`/zones/${zone.zoneId}/dns_records/${dns.id}`, 'DELETE').catch(() => {});
    throw err;
  }
  s.records.push({ host, domain, serverId, ownerId, dnsId: dns.id });
  save(s);
}

export async function release(host: string) {
  const s = readStore();
  const rec = s.records.find((r) => r.host === host);
  if (!rec) return;
  await setRoute(host, null);
  const zone = s.domains.find((d) => d.name === (rec.domain === 'custom' ? s.saasZone : rec.domain));
  if (rec.domain === 'custom' && zone) await cf(`/zones/${zone.zoneId}/custom_hostnames/${rec.dnsId}`, 'DELETE').catch(() => {});
  else
  if (zone) await cf(`/zones/${zone.zoneId}/dns_records/${rec.dnsId}`, 'DELETE').catch(() => {});
  s.records = s.records.filter((r) => r.host !== host);
  save(s);
}

// Lepas domain milik server yang sudah dihapus, supaya tidak mengarah ke server orang lain
export function cleanupDomains() {
  return locked(async () => {
    for (const r of readStore().records) if (!portOf(r.serverId)) await release(r.host);
  });
}

export async function syncRoutes() {
  for (const r of readStore().records) {
    const port = portOf(r.serverId);
    if (port) await setRoute(r.host, r.held ? null : port);
    else await release(r.host);
  }
}

export function setRegistration(open: boolean) {
  const s = readStore();
  s.registrationOpen = open;
  save(s);
}

// Hanya membuang sampah: domain yatim, folder server terhapus, file sementara, cache npm, log PM2
export async function autoClean() {
  await cleanupDomains().catch(console.error);
  const ids = new Set(listAllServers().map((s) => s.id));
  // Jika database kosong atau gagal dibaca, folder server tidak disentuh
  if (ids.size && fs.existsSync(SERVERS_ROOT)) {
    for (const e of fs.readdirSync(SERVERS_ROOT, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const dir = path.join(SERVERS_ROOT, e.name);
      if (!ids.has(e.name)) {
        fs.rmSync(dir, { recursive: true, force: true });
        continue;
      }
      // Lewati symlink agar file di luar folder server tidak ikut terhapus
      const npm = path.join(dir, '.npm');
      if (fs.existsSync(npm) && fs.lstatSync(npm).isDirectory()) {
        fs.rmSync(path.join(npm, '_cacache'), { recursive: true, force: true });
      }
    }
  }
  for (const f of fs.existsSync(DATA_ROOT) ? fs.readdirSync(DATA_ROOT) : []) {
    const p = path.join(DATA_ROOT, f);
    if (f.endsWith('.tmp') && Date.now() - fs.statSync(p).mtimeMs > 3600_000) fs.rmSync(p, { force: true });
  }
  await promisify(execFile)('pm2', ['flush']).catch(() => {});
}

export const khususAdmin = (d: Domain) => d.adminOnly ?? d.name === 'nexrayy.web.id';

export function setAdminOnly(name: string, value: boolean) {
  const s = readStore();
  const d = s.domains.find((x) => x.name === name);
  if (d) d.adminOnly = value;
  save(s);
}

// Kill switch: tahan = subdomain tidak bisa diakses publik, data tetap ada
export async function setHeld(host: string, reason: string) {
  const s = readStore();
  const r = s.records.find((x) => x.host === host);
  if (!r) throw new Error('Subdomain tidak ditemukan.');
  if (reason) {
    await setRoute(host, null);
    r.held = reason;
  } else {
    const port = portOf(r.serverId);
    if (!port) throw new Error('Server tidak ditemukan.');
    await setRoute(host, port);
    r.approved = r.held;
    delete r.held;
  }
  save(s);
}

export async function scanSites() {
  for (const r of readStore().records) {
    const port = portOf(r.serverId);
    if (r.held || r.serverId === 'panel' || !port) continue;
    const { skor, alasan } = await nilai(r.host, path.join(SERVERS_ROOT, r.serverId), port);
    const reason = `Skor ${skor}: ${alasan}`;
    // Yang sudah disetujui admin tidak ditahan lagi selama sinyalnya sama
    if (skor >= AMBANG && reason !== r.approved) await locked(() => setHeld(r.host, reason));
  }
}

export function addReport(host: string, pesan: string) {
  const s = readStore();
  s.reports = [{ waktu: new Date().toISOString(), host, pesan }, ...s.reports].slice(0, 100);
  save(s);
}

export function setLimits(input: Record<string, unknown>) {
  const s = readStore();
  const limits = { ...BATAS_AWAL, ...s.limits };
  for (const k of Object.keys(BATAS_AWAL) as (keyof Limits)[]) {
    const n = Math.floor(Number(input[k]));
    if (input[k] && !(n > 0)) throw new Error('Batas harus angka lebih dari 0.');
    if (n > 0) limits[k] = n;
  }
  if (limits.ramMb < 128) throw new Error('RAM minimal 128 MB.');
  s.limits = limits;
  save(s);
}

// Custom domain milik user (Cloudflare for SaaS). Admin mengaktifkannya sekali.
export async function enableCustom(name: string) {
  const s = readStore();
  const zone = s.domains.find((d) => d.name === name);
  if (!zone) throw new Error('Pilih domain yang sudah ditambahkan.');
  const origin = `saas-origin.${name}`;
  for (const host of [origin, `cname.${name}`]) {
    if ((await cf<unknown[]>(`/zones/${zone.zoneId}/dns_records?name=${host}`)).length) continue;
    await cf(`/zones/${zone.zoneId}/dns_records`, 'POST', {
      type: 'CNAME', name: host, proxied: true,
      content: host === origin ? `${tunnel().id}.cfargotunnel.com` : origin,
    });
  }
  await cf(`/zones/${zone.zoneId}/custom_hostnames/fallback_origin`, 'PUT', { origin });
  s.saasZone = name;
  save(s);
}

export async function claimCustom(input: string, serverId: string, ownerId: string, isAdmin: boolean) {
  const s = readStore();
  const zone = s.domains.find((d) => d.name === s.saasZone);
  if (!zone) throw new Error('Custom domain belum diaktifkan admin.');
  const host = input.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (host.length > 253 || !/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.){2,}[a-z]{2,}$/.test(host)) {
    throw new Error('Isi subdomain lengkap, mis. www.domainku.com');
  }
  if (s.domains.some((d) => host === d.name || host.endsWith(`.${d.name}`))) throw new Error('Domain itu milik layanan ini.');
  if (!isAdmin && NAMA_TIPU.test(host)) throw new Error('Nama mengandung brand atau kata penipuan.');
  if (s.records.some((r) => r.host === host)) throw new Error(`${host} sudah dipakai.`);
  if (!isAdmin && s.records.filter((r) => r.ownerId === ownerId).length >= MAX_PER_USER)
    throw new Error(`Maksimal ${MAX_PER_USER} domain per user.`);
  const port = portOf(serverId);
  if (!port) throw new Error('Server tidak ditemukan.');
  const made = await cf<{ id: string }>(`/zones/${zone.zoneId}/custom_hostnames`, 'POST', {
    hostname: host, ssl: { method: 'http', type: 'dv' },
  });
  try {
    await setRoute(host, port);
  } catch (err) {
    await cf(`/zones/${zone.zoneId}/custom_hostnames/${made.id}`, 'DELETE').catch(() => {});
    throw err;
  }
  s.records.push({ host, domain: 'custom', serverId, ownerId, dnsId: made.id });
  save(s);
}
