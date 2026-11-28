import crypto from 'crypto';

export const DEFAULT_EVENTS_BASE_URL = 'https://pabbdyzone.shop/';

// Tier-1 PlayZ TV AES Keys
const KEY_PX = Buffer.from('cz14RStkN01PVE5w', 'utf8'); // 16 bytes
const IV_PX = Buffer.from('WTlEvckd2UR41sdk', 'utf8'); // 16 bytes

// PlayZ TV substitution cipher alphabet
const PLAIN_ALPHA = 'aAbBcCdDeEfFgGhHiIjJkKlLmMnNoOpPqQrRsStTuUvVwWxXyYzZ';
const CIPHER_ALPHA = 'fFgGjJkKaApPbBmMzZeEnNcCdDrRqQtTvVuUxXhHiIwWyYlLsS';

const decryptMap = new Map<string, string>();
for (let i = 0; i < PLAIN_ALPHA.length; i++) {
  decryptMap.set(CIPHER_ALPHA[i], PLAIN_ALPHA[i]);
}

export function normalizeBaseUrl(raw?: string | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return DEFAULT_EVENTS_BASE_URL;
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

export function decryptPx(rawB64Str: string): string {
  const clean = rawB64Str.replace(/\r?\n/g, '').trim();
  if (clean.startsWith('[') || clean.startsWith('{')) {
    return clean;
  }

  const step1 = Buffer.from(clean, 'base64');
  const swapped = Buffer.from(step1);
  for (let i = 0; i < swapped.length - 1; i += 2) {
    const tmp = swapped[i];
    swapped[i] = swapped[i + 1];
    swapped[i + 1] = tmp;
  }
  swapped.reverse();

  const step4 = Buffer.from(swapped.toString('utf8'), 'base64');
  const decipher = crypto.createDecipheriv('aes-128-cbc', KEY_PX, IV_PX);
  decipher.setAutoPadding(true);
  const decrypted = Buffer.concat([decipher.update(step4), decipher.final()]);
  return decrypted.toString('utf8');
}

export function decryptSubstitution(encryptedContent: string): string {
  const trimmed = encryptedContent.trim();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    return trimmed;
  }

  let substituted = '';
  for (let i = 0; i < trimmed.length; i++) {
    const char = trimmed[i];
    substituted += decryptMap.get(char) || char;
  }

  try {
    return Buffer.from(substituted, 'base64').toString('utf8');
  } catch {
    return substituted;
  }
}

export function decryptAuto(raw: string): string {
  try {
    return decryptPx(raw);
  } catch {
    return decryptSubstitution(raw);
  }
}

export function parseStreamUrl(rawUrl: string): {
  url: string;
  headers: Record<string, string>;
} {
  if (!rawUrl.includes('|')) {
    return { url: rawUrl.trim(), headers: {} };
  }

  const parts = rawUrl.split('|');
  const streamUrl = parts[0].trim();
  const headersPart = parts.slice(1).join('|').trim();
  const headers: Record<string, string> = {};

  headersPart.split('&').forEach((pair) => {
    const eqIdx = pair.indexOf('=');
    if (eqIdx !== -1) {
      const key = decodeURIComponent(pair.substring(0, eqIdx).trim());
      const val = decodeURIComponent(pair.substring(eqIdx + 1).trim());
      headers[key] = val;
    }
  });

  return { url: streamUrl, headers };
}

export function parseEncryptedStreamList(raw: string) {
  const decrypted = decryptAuto(raw);
  const items = JSON.parse(decrypted);
  if (!Array.isArray(items)) {
    throw new Error('Manifest is not an array');
  }

  return items
    .map((item: unknown, idx: number) => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const rawLink = typeof obj.link === 'string' ? obj.link : '';
      if (!rawLink) return null;

      const parsed = parseStreamUrl(rawLink);
      const rawName = typeof obj.name === 'string' ? obj.name.trim() : '';
      const name = rawName || `Server ${idx + 1}`;
      const apiKey = typeof obj.api === 'string' ? obj.api : '';

      let drm: { type: string; kid: string; key: string } | null = null;
      if (apiKey && apiKey.includes(':')) {
        const tokens = apiKey.split(':');
        if (tokens.length >= 2) {
          drm = {
            type: 'clearkey',
            kid: tokens[0].trim(),
            key: tokens[1].trim(),
          };
        }
      }

      return {
        name,
        stream_url: parsed.url,
        scheme: 0,
        drm,
        headers: parsed.headers,
        has_header: Object.keys(parsed.headers).length > 0,
        sort_order: idx,
        active: true,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
}
