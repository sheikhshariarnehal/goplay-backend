import { NextRequest, NextResponse } from 'next/server';
import {
  DEFAULT_EVENTS_BASE_URL,
  decryptAuto,
  normalizeBaseUrl,
  parseEncryptedStreamList,
} from '../../../utils/playz-crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export interface FeedEventItem {
  id: string;
  sport: string;
  league: string;
  teamAName: string;
  teamBName: string;
  teamAFlag: string | null;
  teamBFlag: string | null;
  eventLogo: string | null;
  startTimeIso: string;
  endTimeIso: string | null;
  lifecycleStatus: 'live' | 'upcoming' | 'ended';
  isHot: boolean;
  priority: number;
  links: string | null;
  linkNames: string[];
}

function parseDdMmYyyyTime(dateStr?: unknown, timeStr?: unknown): Date | null {
  if (typeof dateStr !== 'string' || typeof timeStr !== 'string') return null;
  const d = dateStr.split('/').map(Number);
  const t = timeStr.split(':').map(Number);
  if (d.length !== 3 || t.length < 2) return null;
  if ([...d, ...t].some((n) => Number.isNaN(n))) return null;
  return new Date(Date.UTC(d[2], d[1] - 1, d[0], t[0], t[1], t[2] || 0));
}

function parseEventsPayload(raw: string): FeedEventItem[] {
  const decrypted = decryptAuto(raw);
  const decoded = JSON.parse(decrypted);
  if (!Array.isArray(decoded)) return [];

  const nowMs = Date.now();
  const events: FeedEventItem[] = [];

  for (let i = 0; i < decoded.length; i++) {
    const outer = decoded[i];
    if (!outer || typeof outer !== 'object') continue;

    let ev: Record<string, unknown>;
    if ('event' in outer) {
      const inner = (outer as Record<string, unknown>).event;
      if (typeof inner === 'string') {
        try {
          ev = JSON.parse(inner) as Record<string, unknown>;
        } catch {
          continue;
        }
      } else if (inner && typeof inner === 'object') {
        ev = inner as Record<string, unknown>;
      } else {
        continue;
      }
    } else {
      ev = outer as Record<string, unknown>;
    }

    if (ev.visible === false) continue;

    const start =
      parseDdMmYyyyTime(ev.date, ev.time) ??
      (typeof ev.start_time === 'string' ? new Date(ev.start_time) : new Date());
    const end =
      parseDdMmYyyyTime(ev.end_date, ev.end_time) ??
      (typeof ev.end_time === 'string' ? new Date(ev.end_time) : null);

    const rawStatus = String(ev.status ?? '').trim().toLowerCase();
    const isEnded =
      rawStatus === 'finished' ||
      rawStatus === 'completed' ||
      rawStatus === 'ended' ||
      (end !== null && !Number.isNaN(end.getTime()) && nowMs > end.getTime());

    const isLive =
      !isEnded &&
      (rawStatus === 'live' ||
        (!Number.isNaN(start.getTime()) && nowMs >= start.getTime()));

    const lifecycleStatus: 'live' | 'upcoming' | 'ended' = isEnded
      ? 'ended'
      : isLive
        ? 'live'
        : 'upcoming';

    const links = typeof ev.links === 'string' ? ev.links : null;
    const rawId =
      ev.id ?? (links ? links.replaceAll('/', '_') : `ev_${i}_${start.getTime()}`);

    events.push({
      id: String(rawId),
      sport: String(ev.sport || ev.category || 'Sports').trim() || 'Sports',
      league: String(ev.league || ev.eventName || '').trim(),
      teamAName: String(ev.teamAName || 'Team A').trim(),
      teamBName: String(ev.teamBName || 'Team B').trim(),
      teamAFlag: typeof ev.teamAFlag === 'string' ? ev.teamAFlag : null,
      teamBFlag: typeof ev.teamBFlag === 'string' ? ev.teamBFlag : null,
      eventLogo:
        typeof ev.eventLogo === 'string'
          ? ev.eventLogo
          : typeof ev.banner === 'string'
            ? ev.banner
            : null,
      startTimeIso: Number.isNaN(start.getTime())
        ? new Date().toISOString()
        : start.toISOString(),
      endTimeIso:
        end && !Number.isNaN(end.getTime()) ? end.toISOString() : null,
      lifecycleStatus,
      isHot: Boolean(ev.isHot ?? ev.is_featured ?? false),
      priority: Number(ev.priority ?? ev.sort_order ?? 0) || 0,
      links,
      linkNames: Array.isArray(ev.link_names)
        ? ev.link_names.map((x) => String(x))
        : [],
    });
  }

  return events;
}

export async function GET(req: NextRequest) {
  const baseUrlParam = req.nextUrl.searchParams.get('baseUrl');
  const baseUrl = normalizeBaseUrl(baseUrlParam || DEFAULT_EVENTS_BASE_URL);

  try {
    const parsedUrl = new URL(baseUrl);
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      return NextResponse.json(
        { ok: false, error: 'Base URL must use http or https' },
        { status: 400 }
      );
    }
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid baseUrl format' },
      { status: 400 }
    );
  }

  const targetUrl = `${baseUrl.replace(/\/+$/, '')}/events.txt?_t=${Date.now()}`;
  const startedAt = Date.now();

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);

    const res = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 10; Pixel 3 XL) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: `Upstream HTTP ${res.status} ${res.statusText}` },
        { status: res.status }
      );
    }

    const raw = (await res.text()).trim();
    if (!raw) {
      return NextResponse.json(
        { ok: false, error: 'Upstream returned empty events.txt' },
        { status: 502 }
      );
    }

    const events = parseEventsPayload(raw);
    const latencyMs = Date.now() - startedAt;

    const live = events.filter((e) => e.lifecycleStatus === 'live').length;
    const upcoming = events.filter((e) => e.lifecycleStatus === 'upcoming').length;
    const ended = events.filter((e) => e.lifecycleStatus === 'ended').length;

    const sportsCount: Record<string, number> = {};
    for (const ev of events) {
      sportsCount[ev.sport] = (sportsCount[ev.sport] || 0) + 1;
    }

    return NextResponse.json({
      ok: true,
      baseUrl,
      latencyMs,
      summary: {
        total: events.length,
        live,
        upcoming,
        ended,
        sports: sportsCount,
      },
      events,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to fetch events feed',
      },
      { status: 502 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      baseUrl?: string;
      linksPath?: string;
    };
    const linksPath = (body.linksPath ?? '').trim();
    if (!linksPath) {
      return NextResponse.json(
        { ok: false, error: 'linksPath is required' },
        { status: 400 }
      );
    }

    const baseUrl = normalizeBaseUrl(body.baseUrl || DEFAULT_EVENTS_BASE_URL);
    const fullUrl = linksPath.startsWith('http')
      ? linksPath
      : `${baseUrl.replace(/\/+$/, '')}/${linksPath.replace(/^\/+/, '')}?_t=${Date.now()}`;

    const startedAt = Date.now();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    const res = await fetch(fullUrl, {
      method: 'GET',
      headers: {
        'User-Agent': 'Dalvik/2.1.0',
        'Cache-Control': 'no-cache',
      },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: `Upstream HTTP ${res.status} ${res.statusText}` },
        { status: res.status }
      );
    }

    const raw = (await res.text()).trim();
    if (!raw) {
      return NextResponse.json(
        { ok: false, error: 'Empty stream manifest' },
        { status: 502 }
      );
    }

    const servers = parseEncryptedStreamList(raw);
    return NextResponse.json({
      ok: true,
      latencyMs: Date.now() - startedAt,
      servers,
      count: servers.length,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to resolve stream links',
      },
      { status: 500 }
    );
  }
}
