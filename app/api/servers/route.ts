import { NextRequest, NextResponse } from 'next/server';
import {
  createServerRecord,
  getUserById,
  listAllServers,
  listServersForUser,
} from '@/lib/db';
import { getHostInfo, getServerMetrics } from '@/lib/processes';
import { requireAuth } from '@/lib/guards';
import {
  allocateNextPort,
  parseSafeStartupCommand,
  validateServerName,
  validateServerPort,
} from '@/lib/security';
import type { ServerRuntime, ServerWithMetrics } from '@/lib/types';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const servers = listServersForUser(auth.user.id, auth.user.role);
  const enriched: ServerWithMetrics[] = servers.map((srv) => ({
    ...srv,
    metrics: getServerMetrics(srv.id),
  }));

  return NextResponse.json({ servers: enriched });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  try {
    const body = (await req.json()) as {
      ownerId?: string;
      name?: string;
      description?: string;
      runtime?: ServerRuntime;
      startupCommand?: string;
      port?: number | string;
      memoryLimitMb?: number;
      cpuLimitPercent?: number;
      autoRestart?: boolean;
    };

    let targetOwnerId = auth.user.id;
    if (body.ownerId !== undefined && body.ownerId.trim() !== '') {
      const requestedOwnerId = body.ownerId.trim();
      if (requestedOwnerId !== auth.user.id) {
        if (auth.user.role !== 'admin') {
          return NextResponse.json(
            { error: 'Hanya administrator yang dapat membuat server untuk user lain.' },
            { status: 403 }
          );
        }
        const ownerRecord = getUserById(requestedOwnerId);
        if (!ownerRecord) {
          return NextResponse.json(
            { error: 'User pemilik server tidak ditemukan.' },
            { status: 400 }
          );
        }
        targetOwnerId = ownerRecord.id;
      }
    }

    const name = validateServerName(body.name || '');
    const runtime: ServerRuntime = body.runtime === 'python' ? 'python' : 'nodejs';
    const defaultCommand = runtime === 'nodejs' ? 'node index.js' : 'python3 -u main.py';
    const startupCommand = (body.startupCommand || defaultCommand).trim();
    parseSafeStartupCommand(startupCommand, runtime);

    // Tanpa jatah: angka ini hanya disimpan sebagai keterangan server
    const host = getHostInfo();
    const memoryLimitMb = Math.max(512, host.totalMemoryMb - 1024);
    const cpuLimitPercent = host.cpuCores * 100;

    const usedPorts = listAllServers().map((s) => s.port);
    const hasCustomPort =
      body.port !== undefined && body.port !== null && String(body.port).trim() !== '';
    const port = hasCustomPort
      ? validateServerPort(body.port, usedPorts)
      : allocateNextPort(usedPorts);

    const server = await createServerRecord({
      ownerId: targetOwnerId,
      name,
      description: (body.description || '').trim().slice(0, 160),
      runtime,
      startupCommand,
      port,
      memoryLimitMb,
      cpuLimitPercent,
      autoRestart: Boolean(body.autoRestart),
    });

    return NextResponse.json(
      { server: { ...server, metrics: getServerMetrics(server.id) } },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal membuat server.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
