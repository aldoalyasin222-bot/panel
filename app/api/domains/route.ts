import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, requireServerAccess } from '@/lib/guards';
import * as d from '@/lib/domains';

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;
  const admin = auth.user.role === 'admin';
  const serverId = req.nextUrl.searchParams.get('serverId');
  const s = d.readStore();
  return NextResponse.json({
    domains: s.domains.filter((x) => admin || !d.khususAdmin(x)).map((x) => x.name),
    adminOnly: admin ? s.domains.filter(d.khususAdmin).map((x) => x.name) : [],
    reports: admin ? s.reports : [],
    cnameTarget: s.saasZone ? `cname.${s.saasZone}` : '',
    limits: admin ? { ...d.BATAS_AWAL, ...s.limits } : null,
    records: s.records.filter((r) =>
      (admin || r.ownerId === auth.user.id) && (!serverId || (admin && serverId === 'panel') || r.serverId === serverId)),
    registrationOpen: s.registrationOpen,
    hasApi: admin && !!s.apiToken,
    hasConnector: admin && !!s.connectorToken,
  });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;
  const admin = auth.user.role === 'admin';
  const body = await req.json().catch(() => ({}));
  const str = (k: string) => String(body[k] ?? '').trim();
  const action = str('action');

  if ((action === 'claim' || action === 'claimCustom') && str('serverId') !== 'panel') {
    const access = requireServerAccess(req, str('serverId'));
    if (access.error) return access.error;
  } else if (action === 'release') {
    const rec = d.readStore().records.find((r) => r.host === str('host'));
    if (!admin && rec?.ownerId !== auth.user.id) return fail('Akses ditolak.', 403);
  } else if (!admin) {
    return fail('Khusus admin.', 403);
  }

  try {
    await d.locked(async () => {
      if (action === 'keys') await d.saveKeys(str('apiToken'), str('connectorToken'));
      else if (action === 'addDomain') await d.addDomain(str('domain'));
      else if (action === 'removeDomain') d.removeDomain(str('domain'));
      else if (action === 'claim') await d.claim(str('domain'), str('label'), str('serverId'), auth.user.id, admin);
      else if (action === 'release') await d.release(str('host'));
      else if (action === 'registration') d.setRegistration(str('open') === 'true');
      else if (action === 'clean') await d.autoClean();
      else if (action === 'hold') await d.setHeld(str('host'), 'dimatikan admin');
      else if (action === 'unhold') await d.setHeld(str('host'), '');
      else if (action === 'adminOnly') d.setAdminOnly(str('domain'), str('value') === 'true');
      else if (action === 'limits') d.setLimits(body);
      else if (action === 'enableCustom') await d.enableCustom(str('domain'));
      else if (action === 'claimCustom') await d.claimCustom(str('domain'), str('serverId'), auth.user.id, admin);
      else if (action === 'sync') await d.syncRoutes();
      else throw new Error('Aksi tidak dikenal.');
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err instanceof Error ? err.message : 'Gagal.');
  }
}
