import { NextRequest, NextResponse } from 'next/server';
import {
  DEFAULT_EVENTS_BASE_URL,
  normalizeBaseUrl,
  parseEncryptedStreamList,
} from '../../../utils/playz-crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { linksPath, baseUrl } = body as {
      linksPath?: string;
      baseUrl?: string;
    };

    if (!linksPath || typeof linksPath !== 'string') {
      return NextResponse.json({ ok: false, error: 'linksPath is required' }, { status: 400 });
    }

    const cleanPath = linksPath.trim();
    const resolvedBase = normalizeBaseUrl(baseUrl || DEFAULT_EVENTS_BASE_URL);
    const fullUrl = cleanPath.startsWith('http')
      ? cleanPath
      : `${resolvedBase.replace(/\/+$/, '')}/${cleanPath.replace(/^\/+/, '')}`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    const res = await fetch(fullUrl, {
      method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 10; Pixel 3 XL) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36',
      },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: `Upstream HTTP error: ${res.status} ${res.statusText}` },
        { status: res.status }
      );
    }

    const raw = await res.text();
    if (!raw.trim()) {
      return NextResponse.json({ ok: false, error: 'Empty upstream manifest' }, { status: 502 });
    }

    const servers = parseEncryptedStreamList(raw);

    return NextResponse.json({
      ok: true,
      servers,
      count: servers.length,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Internal server error while resolving streams',
      },
      { status: 500 }
    );
  }
}
