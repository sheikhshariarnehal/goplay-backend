import type { GroupedM3uChannel } from './m3u-parser';

export interface CategoryM3uPreviewResult {
  rawCount: number;
  groupedCount: number;
  channels: GroupedM3uChannel[];
}

export function isValidHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function previewCategoryM3uUrl(
  url: string,
  adminToken: string,
): Promise<CategoryM3uPreviewResult> {
  const trimmed = url.trim();
  if (!isValidHttpUrl(trimmed)) {
    throw new Error('Enter a valid http:// or https:// M3U playlist URL.');
  }

  const res = await fetch('/api/automations/parse', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-admin-token': adminToken,
    },
    body: JSON.stringify({ url: trimmed }),
  });

  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error || `Failed to fetch M3U (HTTP ${res.status})`);
  }

  return {
    rawCount: Number(data.count || 0),
    groupedCount: Number(data.groupedCount ?? (data.groupedChannels?.length || 0)),
    channels: Array.isArray(data.groupedChannels) ? data.groupedChannels : [],
  };
}
