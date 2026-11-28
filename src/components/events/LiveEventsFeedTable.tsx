'use client';

import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Check,
  Radio,
  ShieldCheck,
  Tv,
  AlertCircle,
  Loader2,
  Flame,
} from 'lucide-react';
import type { FeedEventItem } from '../../app/api/events-feed/route';

interface ResolvedStreamServer {
  name: string;
  stream_url: string;
  drm: { type: string; kid: string; key: string } | null;
  headers: Record<string, string>;
  has_header: boolean;
}

interface LiveEventsFeedTableProps {
  events: FeedEventItem[];
  baseUrl: string;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

function formatUtcKickoff(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'TBD';
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const month = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${month} ${day} · ${hh}:${mm} UTC`;
}

function formatRelativeTime(iso: string, status: FeedEventItem['lifecycleStatus']): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diffMin = Math.round((d.getTime() - Date.now()) / 60000);
  if (status === 'live') {
    const elapsed = Math.abs(diffMin);
    if (elapsed < 60) return `${elapsed}m in`;
    return `${Math.floor(elapsed / 60)}h ${elapsed % 60}m in`;
  }
  if (status === 'upcoming') {
    if (diffMin < 60) return `in ${Math.max(1, diffMin)}m`;
    if (diffMin < 1440) return `in ${Math.floor(diffMin / 60)}h ${diffMin % 60}m`;
    return `in ${Math.floor(diffMin / 1440)}d`;
  }
  return 'Ended';
}

export default function LiveEventsFeedTable({
  events,
  baseUrl,
  loading,
  error,
  onRetry,
}: LiveEventsFeedTableProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [streamsByEvent, setStreamsByEvent] = useState<
    Record<string, { loading: boolean; error?: string; servers: ResolvedStreamServer[] }>
  >({});
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const toggleInspect = async (event: FeedEventItem) => {
    if (expandedId === event.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(event.id);

    if (!event.links) {
      setStreamsByEvent((prev) => ({
        ...prev,
        [event.id]: { loading: false, error: 'No encrypted stream path attached', servers: [] },
      }));
      return;
    }

    setStreamsByEvent((prev) => ({
      ...prev,
      [event.id]: { loading: true, servers: prev[event.id]?.servers ?? [] },
    }));

    try {
      const res = await fetch('/api/events-feed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl, linksPath: event.links }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setStreamsByEvent((prev) => ({
        ...prev,
        [event.id]: { loading: false, servers: json.servers || [] },
      }));
    } catch (err) {
      setStreamsByEvent((prev) => ({
        ...prev,
        [event.id]: {
          loading: false,
          error: err instanceof Error ? err.message : 'Failed to decrypt streams',
          servers: [],
        },
      }));
    }
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedUrl(text);
      setTimeout(() => setCopiedUrl(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  if (loading && events.length === 0) {
    return (
      <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 divide-y divide-zinc-800/60">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div key={idx} className="px-4 py-3.5 flex items-center justify-between gap-4 animate-pulse">
            <div className="flex items-center gap-3 flex-1">
              <div className="w-16 h-5 rounded bg-zinc-800" />
              <div className="w-24 h-4 rounded bg-zinc-800/80" />
              <div className="w-56 h-4 rounded bg-zinc-800" />
            </div>
            <div className="w-24 h-7 rounded-lg bg-zinc-800" />
          </div>
        ))}
      </div>
    );
  }

  if (error && events.length === 0) {
    return (
      <div className="rounded-xl border border-red-900/40 bg-red-950/20 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-red-300">
              Unable to load live feed from {baseUrl}
            </p>
            <p className="text-xs text-red-400/80 mt-0.5">{error}</p>
          </div>
        </div>
        <button
          onClick={onRetry}
          className="px-3.5 py-2 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-300 text-xs font-semibold border border-red-500/30 transition-colors"
        >
          Retry Feed
        </button>
      </div>
    );
  }

  if (events.length === 0) {
    return (
      <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 py-14 px-6 text-center">
        <Tv className="w-8 h-8 text-zinc-600 mx-auto mb-2.5" />
        <p className="text-sm font-medium text-zinc-300">
          No matching events in this filter
        </p>
        <p className="text-xs text-zinc-500 mt-1">
          Try clearing your search query or switching sport/status filters.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-zinc-800/80 bg-zinc-950/50 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              <th className="py-2.5 px-4">Status</th>
              <th className="py-2.5 px-3">Sport &amp; League</th>
              <th className="py-2.5 px-3">Matchup</th>
              <th className="py-2.5 px-3">Kickoff</th>
              <th className="py-2.5 px-3 text-right">Streams</th>
              <th className="py-2.5 px-4 text-right">Inspect</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/60 text-sm">
            {events.map((ev) => {
              const isExpanded = expandedId === ev.id;
              const streamState = streamsByEvent[ev.id];
              const isSameTeam =
                ev.teamAName.toLowerCase() === ev.teamBName.toLowerCase();

              return (
                <React.Fragment key={ev.id}>
                  <tr
                    onClick={() => toggleInspect(ev)}
                    className={`cursor-pointer transition-colors ${
                      isExpanded
                        ? 'bg-zinc-800/60'
                        : 'hover:bg-zinc-800/35'
                    }`}
                  >
                    <td className="py-3 px-4 whitespace-nowrap">
                      {ev.lifecycleStatus === 'live' ? (
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-red-500/15 text-red-400 border border-red-500/25">
                          <Radio className="w-3 h-3 animate-pulse" />
                          LIVE
                        </span>
                      ) : ev.lifecycleStatus === 'upcoming' ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-blue-500/10 text-blue-400 border border-blue-500/20">
                          UPCOMING
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-zinc-800 text-zinc-400 border border-zinc-700/60">
                          ENDED
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-3">
                      <div className="flex flex-col">
                        <span className="text-xs font-semibold text-zinc-200">
                          {ev.sport}
                        </span>
                        {ev.league && (
                          <span className="text-xs text-zinc-400 truncate max-w-[190px]">
                            {ev.league}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2 min-w-[200px]">
                        <span className="font-medium text-zinc-100">
                          {isSameTeam
                            ? ev.teamAName
                            : `${ev.teamAName} vs ${ev.teamBName}`}
                        </span>
                        {ev.isHot && (
                          <span
                            title="Featured / Hot Match"
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/25"
                          >
                            <Flame className="w-2.5 h-2.5" />
                            HOT
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap tabular-nums">
                      <div className="flex flex-col">
                        <span className="text-xs text-zinc-200">
                          {formatUtcKickoff(ev.startTimeIso)}
                        </span>
                        <span className="text-[11px] text-zinc-400">
                          {formatRelativeTime(ev.startTimeIso, ev.lifecycleStatus)}
                        </span>
                      </div>
                    </td>

                    <td className="py-3 px-3 text-right whitespace-nowrap tabular-nums">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-zinc-800/80 text-zinc-200 border border-zinc-700/60">
                        {ev.linkNames.length > 0
                          ? `${ev.linkNames.length} channels`
                          : ev.links
                            ? 'Encrypted'
                            : '0'}
                      </span>
                    </td>

                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleInspect(ev);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-zinc-300 hover:text-white bg-zinc-800/70 hover:bg-zinc-700/80 border border-zinc-700/60 transition-colors"
                      >
                        {isExpanded ? (
                          <>
                            <ChevronDown className="w-3.5 h-3.5" />
                            Hide
                          </>
                        ) : (
                          <>
                            <ChevronRight className="w-3.5 h-3.5" />
                            Streams
                          </>
                        )}
                      </button>
                    </td>
                  </tr>

                  {isExpanded && (
                    <tr className="bg-zinc-950/70">
                      <td colSpan={6} className="px-4 py-3.5 border-t border-zinc-800/80">
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-zinc-300">
                              Decrypted Stream Channels{' '}
                              {ev.links && (
                                <code className="ml-1.5 px-1.5 py-0.5 rounded bg-zinc-900 text-zinc-400 font-mono text-[11px] border border-zinc-800">
                                  {ev.links}
                                </code>
                              )}
                            </span>
                            {streamState && !streamState.loading && (
                              <span className="text-zinc-400 tabular-nums">
                                {streamState.servers.length} active stream(s)
                              </span>
                            )}
                          </div>

                          {streamState?.loading && (
                            <div className="flex items-center gap-2 py-3 text-xs text-zinc-400">
                              <Loader2 className="w-4 h-4 animate-spin text-purple-400" />
                              Decrypting live stream channels from source...
                            </div>
                          )}

                          {streamState?.error && (
                            <div className="text-xs text-red-400 py-2">
                              {streamState.error}
                            </div>
                          )}

                          {!streamState?.loading &&
                            !streamState?.error &&
                            streamState?.servers &&
                            streamState.servers.length > 0 && (
                              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                                {streamState.servers.map((srv, idx) => (
                                  <div
                                    key={`${srv.name}-${idx}`}
                                    className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-zinc-900/90 border border-zinc-800"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-2">
                                        <span className="text-xs font-semibold text-zinc-100 truncate">
                                          {srv.name}
                                        </span>
                                        {srv.drm && (
                                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-purple-500/15 text-purple-300 border border-purple-500/25">
                                            <ShieldCheck className="w-2.5 h-2.5" />
                                            ClearKey
                                          </span>
                                        )}
                                        {srv.has_header && (
                                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-zinc-800 text-zinc-300 border border-zinc-700">
                                            Headers
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-[11px] font-mono text-zinc-400 truncate mt-0.5">
                                        {srv.stream_url}
                                      </p>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => copyText(srv.stream_url)}
                                      title="Copy stream URL"
                                      className="p-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white transition-colors shrink-0"
                                    >
                                      {copiedUrl === srv.stream_url ? (
                                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                                      ) : (
                                        <Copy className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
