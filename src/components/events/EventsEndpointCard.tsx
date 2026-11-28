'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Globe,
  Save,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Activity,
} from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface FeedTestSummary {
  ok: boolean;
  latencyMs?: number;
  total?: number;
  live?: number;
  upcoming?: number;
  ended?: number;
  error?: string;
}

interface EventsEndpointCardProps {
  supabaseAdmin: SupabaseClient;
  onNotify: (type: 'success' | 'error', msg: string) => void;
  onActiveBaseUrlChange: (url: string) => void;
  onFeedTested?: (url: string) => void;
}

const DEFAULT_EVENTS_BASE_URL = 'https://pabbdyzone.shop/';

function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_EVENTS_BASE_URL;
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

export default function EventsEndpointCard({
  supabaseAdmin,
  onNotify,
  onActiveBaseUrlChange,
  onFeedTested,
}: EventsEndpointCardProps) {
  const [savedUrl, setSavedUrl] = useState<string>(DEFAULT_EVENTS_BASE_URL);
  const [draftUrl, setDraftUrl] = useState<string>(DEFAULT_EVENTS_BASE_URL);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [testing, setTesting] = useState<boolean>(false);
  const [testResult, setTestResult] = useState<FeedTestSummary | null>(null);

  const loadEndpoint = useCallback(async () => {
    try {
      setLoading(true);
      const { data, error } = await supabaseAdmin
        .from('app_settings')
        .select('events_base_url')
        .eq('id', 1)
        .maybeSingle();

      if (error) throw error;
      const current = normalizeBaseUrl(
        data?.events_base_url || DEFAULT_EVENTS_BASE_URL
      );
      setSavedUrl(current);
      setDraftUrl(current);
      onActiveBaseUrlChange(current);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Failed to load events base URL'
      );
    } finally {
      setLoading(false);
    }
  }, [supabaseAdmin, onNotify, onActiveBaseUrlChange]);

  useEffect(() => {
    loadEndpoint();
  }, [loadEndpoint]);

  const handleTest = async () => {
    const normalized = normalizeBaseUrl(draftUrl);
    try {
      const parsed = new URL(normalized);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        onNotify('error', 'Base URL must start with http:// or https://');
        return;
      }
    } catch {
      onNotify('error', 'Enter a valid URL (e.g. https://pabbdyzone.shop/)');
      return;
    }

    try {
      setTesting(true);
      setTestResult(null);
      const res = await fetch(
        `/api/events-feed?baseUrl=${encodeURIComponent(normalized)}`
      );
      const json = await res.json();
      if (!res.ok || !json.ok) {
        const msg = json.error || `HTTP ${res.status}`;
        setTestResult({ ok: false, error: msg });
        onNotify('error', `Feed probe failed: ${msg}`);
        return;
      }

      setTestResult({
        ok: true,
        latencyMs: json.latencyMs,
        total: json.summary?.total ?? 0,
        live: json.summary?.live ?? 0,
        upcoming: json.summary?.upcoming ?? 0,
        ended: json.summary?.ended ?? 0,
      });
      onFeedTested?.(normalized);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Probe request failed';
      setTestResult({ ok: false, error: msg });
      onNotify('error', msg);
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeBaseUrl(draftUrl);

    try {
      const parsed = new URL(normalized);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        onNotify('error', 'Base URL must start with http:// or https://');
        return;
      }
    } catch {
      onNotify('error', 'Please enter a valid URL (e.g. https://pabbdyzone.shop/)');
      return;
    }

    try {
      setSaving(true);
      const { data: settingsRow } = await supabaseAdmin
        .from('app_settings')
        .select('events_version')
        .eq('id', 1)
        .maybeSingle();

      const nextVersion =
        ((settingsRow?.events_version as number | null) ?? 1) + 1;

      const { error } = await supabaseAdmin
        .from('app_settings')
        .update({
          events_base_url: normalized,
          events_version: nextVersion,
        })
        .eq('id', 1);

      if (error) throw error;

      setSavedUrl(normalized);
      setDraftUrl(normalized);
      onActiveBaseUrlChange(normalized);
      onNotify(
        'success',
        'Domain saved & pushed to all active apps via Supabase Realtime'
      );
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Failed to update events base URL'
      );
    } finally {
      setSaving(false);
    }
  };

  const hasChanges = normalizeBaseUrl(draftUrl) !== savedUrl;

  return (
    <div className="rounded-xl bg-zinc-900/60 border border-zinc-800/80 px-4 py-3.5">
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="p-2 rounded-lg bg-zinc-800/80 border border-zinc-700/60 text-purple-400 shrink-0">
            <Globe className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-zinc-100">
                Source Domain
              </span>
              {!loading && !hasChanges && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  <CheckCircle2 className="w-3 h-3" />
                  Synced
                </span>
              )}
              {hasChanges && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-500/10 text-amber-400 border border-amber-500/20">
                  <AlertTriangle className="w-3 h-3" />
                  Unsaved Change
                </span>
              )}
              {testResult && (
                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium tabular-nums border ${
                    testResult.ok
                      ? 'bg-zinc-800/90 text-zinc-200 border-zinc-700'
                      : 'bg-red-500/10 text-red-400 border-red-500/20'
                  }`}
                >
                  <Activity className="w-3 h-3" />
                  {testResult.ok
                    ? `${testResult.latencyMs}ms · ${testResult.live} Live / ${testResult.total} Total`
                    : testResult.error}
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-400 mt-0.5 truncate">
              Cached locally by apps; serves{' '}
              <code className="text-zinc-300 font-mono text-[11px]">
                events.txt
              </code>
              ,{' '}
              <code className="text-zinc-300 font-mono text-[11px]">
                event_cats.txt
              </code>
              , and{' '}
              <code className="text-zinc-300 font-mono text-[11px]">
                pro/
              </code>{' '}
              streams.
            </p>
          </div>
        </div>

        <form
          onSubmit={handleSave}
          className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 xl:w-[540px] shrink-0"
        >
          <input
            type="url"
            value={draftUrl}
            onChange={(e) => {
              setDraftUrl(e.target.value);
              setTestResult(null);
            }}
            placeholder="https://pabbdyzone.shop/"
            disabled={loading || saving}
            className="flex-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm font-mono text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-purple-500 transition-colors"
            required
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleTest}
              disabled={loading || saving || testing}
              className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold border border-zinc-700/70 transition-colors disabled:opacity-40"
            >
              <Activity
                className={`w-3.5 h-3.5 ${testing ? 'animate-pulse text-purple-400' : ''}`}
              />
              {testing ? 'Testing...' : 'Test Feed'}
            </button>
            <button
              type="button"
              onClick={loadEndpoint}
              disabled={loading || saving}
              title="Reload saved URL from DB"
              className="p-2 rounded-lg bg-zinc-800/80 hover:bg-zinc-800 text-zinc-300 border border-zinc-700/60 transition-colors disabled:opacity-40"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
              />
            </button>
            <button
              type="submit"
              disabled={loading || saving || !hasChanges}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-40 disabled:hover:bg-purple-600 text-white text-xs font-semibold transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Pushing...' : 'Save & Push'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
