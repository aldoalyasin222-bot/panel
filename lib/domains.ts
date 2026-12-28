import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DATA_ROOT, SERVERS_ROOT, getServerById, listAllServers } from './db';

export interface Domain { name: string; zoneId: string }
export interface DomainRecord { host: string; domain: string; serverId: string; ownerId: string; dnsId: string }
interface Store { apiToken: string; connectorToken: string; domains: Domain[]; records: DomainRecord[]; registrationOpen: boolean }

const FILE = path.join(DATA_ROOT, 'domains.json');
const RESERVED = ['www', 'mail', 'ftp', 'ns1', 'ns2', 'admin', 'api', 'panel'];
const MAX_PER_USER = 3;

export function readStore(): Store {
  const empty: Store = { apiToken: '', connectorToken: '', domains: [], records: [], registrationOpen: true };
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
  if (s.records.some((r) => r.domain === name)) throw new Error('Masih ada subdomain aktif di domain ini. Hapus dulu.');
  s.domains = s.domains.filter((d) => d.name !== name);
  save(s);
}

export async function claim(domain: string, labelInput: string, serverId: string, ownerId: string, isAdmin: boolean) {
  const s = readStore();
  const zone = s.domains.find((d) => d.name === domain);
  if (!zone) throw new Error('Pilih domain yang tersedia.');
  const label = labelInput.trim().toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/.test(label)) throw new Error('Awalan hanya huruf, angka, dan "-" (maks. 32).');
  if (!isAdmin && RESERVED.includes(label)) throw new Error('Nama itu dicadangkan.');
  if (!isAdmin && s.records.filter((r) => r.ownerId === ownerId).length >= MAX_PER_USER)
    throw new Error(`Maksimal ${MAX_PER_USER} domain per user.`);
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
  const zone = s.domains.find((d) => d.name === rec.domain);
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
    if (port) await setRoute(r.host, port);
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
