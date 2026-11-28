'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Globe, Save, RefreshCw, CheckCircle2, AlertTriangle } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';

interface EventsEndpointCardProps {
  supabaseAdmin: SupabaseClient;
  onNotify: (type: 'success' | 'error', msg: string) => void;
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
}: EventsEndpointCardProps) {
  const [savedUrl, setSavedUrl] = useState<string>(DEFAULT_EVENTS_BASE_URL);
  const [draftUrl, setDraftUrl] = useState<string>(DEFAULT_EVENTS_BASE_URL);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);

  const loadEndpoint = useCallback(async () => {
    try {
      setLoading(true);
      const { data, error } = await supabaseAdmin
        .from('app_settings')
        .select('events_base_url')
        .eq('id', 1)
        .maybeSingle();

      if (error) throw error;
      const current = normalizeBaseUrl(data?.events_base_url || DEFAULT_EVENTS_BASE_URL);
      setSavedUrl(current);
      setDraftUrl(current);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Failed to load events base URL'
      );
    } finally {
      setLoading(false);
    }
  }, [supabaseAdmin, onNotify]);

  useEffect(() => {
    let ignore = false;
    const init = async () => {
      try {
        setLoading(true);
        const { data, error } = await supabaseAdmin
          .from('app_settings')
          .select('events_base_url')
          .eq('id', 1)
          .maybeSingle();

        if (error) throw error;
        if (!ignore) {
          const current = normalizeBaseUrl(data?.events_base_url || DEFAULT_EVENTS_BASE_URL);
          setSavedUrl(current);
          setDraftUrl(current);
        }
      } catch (err) {
        if (!ignore) {
          onNotify(
            'error',
            err instanceof Error ? err.message : 'Failed to load events base URL'
          );
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    };

    init();
    return () => {
      ignore = true;
    };
  }, [supabaseAdmin, onNotify]);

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

      const nextVersion = ((settingsRow?.events_version as number | null) ?? 1) + 1;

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
      onNotify(
        'success',
        'Events base domain updated & pushed to all active apps in real time'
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
    <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800/80 p-4 sm:p-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Globe className="w-4 h-4 text-purple-400" />
            <span>Live Events Source Domain</span>
            {!loading && !hasChanges && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                <CheckCircle2 className="w-3 h-3" />
                Synced
              </span>
            )}
            {hasChanges && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/10 text-amber-400 border border-amber-500/20">
                <AlertTriangle className="w-3 h-3" />
                Unsaved
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-400">
            Apps cache this domain locally and only update when you save a new URL here (via Supabase Realtime). Serves{' '}
            <code className="text-zinc-300">events.txt</code>,{' '}
            <code className="text-zinc-300">event_cats.txt</code>, and{' '}
            <code className="text-zinc-300">pro/</code> streams.
          </p>
        </div>

        <form onSubmit={handleSave} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1 max-w-xl">
          <input
            type="url"
            value={draftUrl}
            onChange={(e) => setDraftUrl(e.target.value)}
            placeholder="https://pabbdyzone.shop/"
            disabled={loading || saving}
            className="flex-1 px-3.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500 transition-colors"
            required
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadEndpoint}
              disabled={loading || saving}
              title="Reload from database"
              className="p-2 rounded-xl bg-zinc-800/80 hover:bg-zinc-800 text-zinc-300 border border-zinc-700/60 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="submit"
              disabled={loading || saving || !hasChanges}
              className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-40 disabled:hover:bg-purple-600 text-white text-sm font-semibold transition-all"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Updating...' : 'Save & Push'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
