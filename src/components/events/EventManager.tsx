'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createAdminSupabaseClient } from '../../utils/supabase';
import { AlertCircle, Check, Trash2, CheckCircle, Calendar, Search, Radio, Database } from 'lucide-react';
import 'flag-icons/css/flag-icons.min.css';

import EventHeader from './EventHeader';
import EventsEndpointCard from './EventsEndpointCard';
import LiveEventsFeedTable from './LiveEventsFeedTable';
import EventFilters from './EventFilters';
import EventTable from './EventTable';
import EventCard from './EventCard';
import EventFormModal from './EventFormModal';
import type { FeedEventItem } from '../../app/api/events-feed/route';
import {
  EventData, ChannelData, PlaylistData, EventFormState,
  defaultFormState, eventToFormState, formStateToPayload, cleanFlagValue,
  parseLocalDateTime,
} from './utils';

interface EventManagerProps {
  adminToken: string;
  onRefreshStats: () => void;
}

export default function EventManager({ adminToken, onRefreshStats }: EventManagerProps) {
  // ── Data state ──────────────────────────────────────────────────────
  const [events, setEvents] = useState<EventData[]>([]);
  const [channels, setChannels] = useState<ChannelData[]>([]);
  const [playlists, setPlaylists] = useState<PlaylistData[]>([]);
  const [loading, setLoading] = useState(true);

  // ── Live Feed state (from events_base_url) ──────────────────────────
  const [activeBaseUrl, setActiveBaseUrl] = useState<string>('https://pabbdyzone.shop/');
  const [feedEvents, setFeedEvents] = useState<FeedEventItem[]>([]);
  const [feedLoading, setFeedLoading] = useState<boolean>(true);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [sourceTab, setSourceTab] = useState<'feed' | 'db'>('feed');
  const [feedStatusFilter, setFeedStatusFilter] = useState<'all' | 'live' | 'upcoming' | 'ended'>('all');
  const [feedSportFilter, setFeedSportFilter] = useState<string>('All');
  const [feedSearch, setFeedSearch] = useState<string>('');

  // ── UI state ────────────────────────────────────────────────────────
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // ── Form state ──────────────────────────────────────────────────────
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<EventFormState>(defaultFormState);

  // ── Pagination ──────────────────────────────────────────────────────
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  const supabaseAdmin = useMemo(() => createAdminSupabaseClient(adminToken), [adminToken]);

  // ── Data fetching ───────────────────────────────────────────────────
  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const [evRes, plRes] = await Promise.all([
        supabaseAdmin.from('events').select('*').order('start_time', { ascending: true }),
        supabaseAdmin.from('playlists').select('*').order('name', { ascending: true }),
      ]);

      if (evRes.error) throw evRes.error;
      if (plRes.error) throw plRes.error;

      // Fetch all Channels using pagination (bypass 1000-row PostgREST limit)
      const BATCH_SIZE = 1000;
      let offset = 0;
      const allChannels: any[] = [];

      while (true) {
        const { data: batch, error: chErr } = await supabaseAdmin
          .from('channels')
          .select('id, name, category')
          .order('name', { ascending: true })
          .range(offset, offset + BATCH_SIZE - 1);

        if (chErr) throw chErr;
        if (!batch || batch.length === 0) break;
        allChannels.push(...batch);

        if (batch.length < BATCH_SIZE) break;
        offset += BATCH_SIZE;
      }

      setEvents(evRes.data || []);
      setChannels(allChannels);
      setPlaylists(plRes.data || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch data');
    } finally {
      setLoading(false);
    }
  }, [supabaseAdmin]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const fetchLiveFeed = useCallback(async (targetBaseUrl?: string) => {
    const urlToUse = targetBaseUrl || activeBaseUrl;
    try {
      setFeedLoading(true);
      setFeedError(null);
      const res = await fetch(
        `/api/events-feed?baseUrl=${encodeURIComponent(urlToUse)}`
      );
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setFeedEvents(json.events || []);
    } catch (err) {
      setFeedError(
        err instanceof Error ? err.message : 'Failed to load live feed'
      );
    } finally {
      setFeedLoading(false);
    }
  }, [activeBaseUrl]);

  useEffect(() => {
    fetchLiveFeed(activeBaseUrl);
  }, [activeBaseUrl, fetchLiveFeed]);

  // ── Notifications ───────────────────────────────────────────────────
  const notify = useCallback((type: 'success' | 'error', msg: string) => {
    if (type === 'success') {
      setSuccess(msg);
      setTimeout(() => setSuccess(null), 3000);
    } else {
      setError(msg);
      setTimeout(() => setError(null), 4000);
    }
  }, []);

  // ── Filtering ───────────────────────────────────────────────────────
  const filteredEvents = useMemo(() => {
    const term = searchTerm.toLowerCase().trim();
    return events.filter(event => {
      const home = event.home_team?.name || '';
      const away = event.away_team?.name || '';
      const text = `${home} ${away} ${event.league} ${event.sport} ${event.id}`.toLowerCase();
      const matchesSearch = !term || text.includes(term);
      const matchesStatus = statusFilter === 'all' || event.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [events, searchTerm, statusFilter]);

  // ── Pagination ──────────────────────────────────────────────────────
  const totalPages = Math.ceil(filteredEvents.length / itemsPerPage);
  const paginatedEvents = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredEvents.slice(start, start + itemsPerPage);
  }, [filteredEvents, currentPage]);

  // Reset page when filters change
  useEffect(() => { setCurrentPage(1); setSelectedIds([]); }, [searchTerm, statusFilter]);

  // ── Form handlers ───────────────────────────────────────────────────
  const openNewForm = useCallback(() => {
    setEditingId(null);
    setFormData(defaultFormState);
    setIsFormOpen(true);
  }, []);

  const openEditForm = useCallback((event: EventData) => {
    setEditingId(event.id);
    setFormData(eventToFormState(event));
    setIsFormOpen(true);
  }, []);

  const closeForm = useCallback(() => {
    setIsFormOpen(false);
    setEditingId(null);
    setFormData(defaultFormState);
  }, []);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.home_name.trim() || !formData.away_name.trim()) {
      notify('error', 'Both team names are required');
      return;
    }

    try {
      if (editingId) {
        // Update
        const { error: err } = await supabaseAdmin
          .from('events')
          .update(formStateToPayload(formData))
          .eq('id', editingId);
        if (err) throw err;
        notify('success', 'Match event updated successfully');
      } else {
        // Create
        if (!formData.id.trim()) {
          notify('error', 'Event ID/Slug is required');
          return;
        }
        const idExists = events.some(ev => ev.id === formData.id.toLowerCase().trim());
        if (idExists) {
          notify('error', 'Event ID already exists');
          return;
        }
        const cleanId = formData.id.toLowerCase().replace(/[^a-z0-9-_]/g, '-').trim();
        const { error: err } = await supabaseAdmin
          .from('events')
          .insert({ id: cleanId, ...formStateToPayload(formData) });
        if (err) throw err;
        notify('success', 'Match event scheduled successfully');
      }
      closeForm();
      fetchData();
      onRefreshStats();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Operation failed');
    }
  }, [editingId, formData, events, supabaseAdmin, closeForm, fetchData, onRefreshStats, notify]);

  // ── Inline actions ──────────────────────────────────────────────────
  const handleDelete = useCallback(async (id: string) => {
    if (!confirm(`Delete event "${id}"?`)) return;
    try {
      const { error: err } = await supabaseAdmin.from('events').delete().eq('id', id);
      if (err) throw err;
      notify('success', 'Event deleted');
      fetchData();
      onRefreshStats();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to delete');
    }
  }, [supabaseAdmin, fetchData, onRefreshStats, notify]);

  const handleStatusChange = useCallback(async (id: string, newStatus: string) => {
    try {
      const { error: err } = await supabaseAdmin.from('events').update({ status: newStatus }).eq('id', id);
      if (err) throw err;
      notify('success', `Status → ${newStatus}`);
      setEvents(prev => prev.map(ev => ev.id === id ? { ...ev, status: newStatus } : ev));
      onRefreshStats();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update status');
    }
  }, [supabaseAdmin, onRefreshStats, notify]);

  const handleToggleFeatured = useCallback(async (id: string, current: boolean) => {
    try {
      const { error: err } = await supabaseAdmin.from('events').update({ is_featured: !current }).eq('id', id);
      if (err) throw err;
      notify('success', !current ? 'Featured ⭐' : 'Unfeatured');
      setEvents(prev => prev.map(ev => ev.id === id ? { ...ev, is_featured: !current } : ev));
      onRefreshStats();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to toggle featured');
    }
  }, [supabaseAdmin, onRefreshStats, notify]);

  const handleDuplicate = useCallback((event: EventData) => {
    setEditingId(null);
    setFormData({
      ...eventToFormState(event),
      id: event.id + '-copy',
      status: 'upcoming',
    });
    setIsFormOpen(true);
  }, []);

  // ── Bulk actions ────────────────────────────────────────────────────
  const handleSelectToggle = useCallback((id: string) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  }, []);

  const handleSelectAll = useCallback((ids: string[]) => {
    const allSelected = ids.every(id => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds(prev => prev.filter(id => !ids.includes(id)));
    } else {
      setSelectedIds(prev => [...new Set([...prev, ...ids])]);
    }
  }, [selectedIds]);

  const handleBulkDelete = useCallback(async () => {
    if (!confirm(`Delete ${selectedIds.length} selected events?`)) return;
    try {
      const { error: err } = await supabaseAdmin.from('events').delete().in('id', selectedIds);
      if (err) throw err;
      notify('success', `${selectedIds.length} events deleted`);
      setSelectedIds([]);
      fetchData();
      onRefreshStats();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Bulk delete failed');
    }
  }, [selectedIds, supabaseAdmin, fetchData, onRefreshStats, notify]);

  const handleBulkComplete = useCallback(async () => {
    try {
      const { error: err } = await supabaseAdmin.from('events').update({ status: 'completed' }).in('id', selectedIds);
      if (err) throw err;
      notify('success', `${selectedIds.length} events marked completed`);
      setSelectedIds([]);
      fetchData();
      onRefreshStats();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Bulk update failed');
    }
  }, [selectedIds, supabaseAdmin, fetchData, onRefreshStats, notify]);

  // ── Keyboard shortcuts ──────────────────────────────────────────────
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'n' && !e.ctrlKey && !e.metaKey && !isFormOpen) {
        e.preventDefault();
        openNewForm();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isFormOpen, openNewForm]);

  const feedLiveCount = useMemo(
    () => feedEvents.filter((e) => e.lifecycleStatus === 'live').length,
    [feedEvents]
  );
  const feedUpcomingCount = useMemo(
    () => feedEvents.filter((e) => e.lifecycleStatus === 'upcoming').length,
    [feedEvents]
  );
  const feedEndedCount = useMemo(
    () => feedEvents.filter((e) => e.lifecycleStatus === 'ended').length,
    [feedEvents]
  );

  const feedSports = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const ev of feedEvents) {
      counts[ev.sport] = (counts[ev.sport] || 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [feedEvents]);

  const filteredFeedEvents = useMemo(() => {
    const q = feedSearch.trim().toLowerCase();
    return feedEvents
      .filter((ev) => {
        if (feedStatusFilter !== 'all' && ev.lifecycleStatus !== feedStatusFilter) {
          return false;
        }
        if (feedSportFilter !== 'All' && ev.sport !== feedSportFilter) {
          return false;
        }
        if (!q) return true;
        const hay = `${ev.teamAName} ${ev.teamBName} ${ev.league} ${ev.sport}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        const rank = { live: 0, upcoming: 1, ended: 2 };
        if (rank[a.lifecycleStatus] !== rank[b.lifecycleStatus]) {
          return rank[a.lifecycleStatus] - rank[b.lifecycleStatus];
        }
        if (b.priority !== a.priority) return b.priority - a.priority;
        return new Date(a.startTimeIso).getTime() - new Date(b.startTimeIso).getTime();
      });
  }, [feedEvents, feedSearch, feedStatusFilter, feedSportFilter]);

  // ── Render ──────────────────────────────────────────────────────────
  return (
    <div className="space-y-4">
      {/* Header */}
      <EventHeader
        liveCount={feedLiveCount}
        upcomingCount={feedUpcomingCount}
        endedCount={feedEndedCount}
        customCount={events.length}
        feedLoading={feedLoading}
        onRefreshFeed={() => fetchLiveFeed(activeBaseUrl)}
        onScheduleNew={openNewForm}
      />

      {/* Admin Live Events Domain Config */}
      <EventsEndpointCard
        supabaseAdmin={supabaseAdmin}
        onNotify={notify}
        onActiveBaseUrlChange={setActiveBaseUrl}
        onFeedTested={(testedUrl) => {
          setSourceTab('feed');
          fetchLiveFeed(testedUrl);
        }}
      />

      {/* Notifications */}
      {error && (
        <div className="p-3.5 rounded-xl bg-red-950/40 border border-red-900/50 text-red-400 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-900/50 text-emerald-400 text-sm flex items-center gap-2">
          <Check className="w-4 h-4 flex-shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {/* Unified Source Mode Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-zinc-900/80 border border-zinc-800/80">
          <button
            type="button"
            onClick={() => setSourceTab('feed')}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              sourceTab === 'feed'
                ? 'bg-purple-600 text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            Live Source Feed
            <span className="px-1.5 py-0.2 rounded bg-black/25 text-[11px] tabular-nums">
              {feedEvents.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSourceTab('db')}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              sourceTab === 'db'
                ? 'bg-purple-600 text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            Custom DB Matches
            <span className="px-1.5 py-0.2 rounded bg-black/25 text-[11px] tabular-nums">
              {events.length}
            </span>
          </button>
        </div>

        {sourceTab === 'feed' && (
          <span className="text-xs text-zinc-400 tabular-nums">
            Showing {filteredFeedEvents.length} of {feedEvents.length} fixtures
          </span>
        )}
      </div>

      {sourceTab === 'feed' ? (
        <div className="space-y-3">
          {/* Feed Filter Bar */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={feedSearch}
                onChange={(e) => setFeedSearch(e.target.value)}
                placeholder="Search team, league, or sport..."
                className="w-full pl-9 pr-3 py-2 rounded-lg bg-zinc-900/70 border border-zinc-800 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-purple-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(['all', 'live', 'upcoming', 'ended'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setFeedStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors border ${
                    feedStatusFilter === st
                      ? 'bg-purple-600/20 text-purple-300 border-purple-500/40'
                      : 'bg-zinc-900/60 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                  }`}
                >
                  {st === 'all'
                    ? `All (${feedEvents.length})`
                    : st === 'live'
                      ? `Live (${feedLiveCount})`
                      : st === 'upcoming'
                        ? `Upcoming (${feedUpcomingCount})`
                        : `Ended (${feedEndedCount})`}
                </button>
              ))}
            </div>
          </div>

          {/* Sport Filter Chips */}
          {feedSports.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFeedSportFilter('All')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  feedSportFilter === 'All'
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200 border border-zinc-800'
                }`}
              >
                All Sports
              </button>
              {feedSports.map(([sport, count]) => (
                <button
                  key={sport}
                  type="button"
                  onClick={() => setFeedSportFilter(sport)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors tabular-nums ${
                    feedSportFilter === sport
                      ? 'bg-zinc-100 text-zinc-950'
                      : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200 border border-zinc-800'
                  }`}
                >
                  {sport} ({count})
                </button>
              ))}
            </div>
          )}

          <LiveEventsFeedTable
            events={filteredFeedEvents}
            baseUrl={activeBaseUrl}
            loading={feedLoading}
            error={feedError}
            onRetry={() => fetchLiveFeed(activeBaseUrl)}
          />
        </div>
      ) : (
        /* Custom Supabase DB Matches */
        <div className="p-5 rounded-2xl glass-panel space-y-4">
        <EventFilters
          searchTerm={searchTerm}
          onSearchChange={setSearchTerm}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          totalCount={events.length}
          filteredCount={filteredEvents.length}
        />

        {/* Bulk action bar */}
        {selectedIds.length > 0 && (
          <div className="flex items-center justify-between p-3 bg-purple-950/20 border border-purple-500/20 rounded-xl animate-fadeIn">
            <span className="text-xs font-semibold text-purple-300">
              {selectedIds.length} event{selectedIds.length > 1 ? 's' : ''} selected
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={handleBulkComplete}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600/80 hover:bg-emerald-600 text-white rounded-lg text-xs font-semibold transition-all"
              >
                <CheckCircle className="w-3 h-3" />
                Mark Completed
              </button>
              <button
                onClick={handleBulkDelete}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-red-600/80 hover:bg-red-600 text-white rounded-lg text-xs font-semibold transition-all"
              >
                <Trash2 className="w-3 h-3" />
                Delete
              </button>
              <button
                onClick={() => setSelectedIds([])}
                className="px-3 py-1.5 text-xs text-zinc-400 hover:text-white transition-all"
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {/* Content */}
        {loading ? (
          /* Skeleton loading */
          <div className="space-y-3">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="h-16 rounded-xl bg-zinc-900/60 animate-pulse" />
            ))}
          </div>
        ) : filteredEvents.length === 0 ? (
          /* Empty state */
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="w-16 h-16 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mb-4">
              <Calendar className="w-7 h-7 text-zinc-700" />
            </div>
            <h3 className="text-sm font-semibold text-zinc-400 mb-1">No matches found</h3>
            <p className="text-xs text-zinc-600 max-w-[280px]">
              {searchTerm || statusFilter !== 'all'
                ? 'Try adjusting your search or filters'
                : 'Schedule your first match to get started'
              }
            </p>
            {!searchTerm && statusFilter === 'all' && (
              <button
                onClick={openNewForm}
                className="mt-4 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-semibold transition-all"
              >
                Schedule First Match
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop table view */}
            {viewMode === 'table' && (
              <EventTable
                events={paginatedEvents}
                channels={channels}
                selectedIds={selectedIds}
                onSelectToggle={handleSelectToggle}
                onSelectAll={handleSelectAll}
                onEdit={openEditForm}
                onDelete={handleDelete}
                onDuplicate={handleDuplicate}
                onStatusChange={handleStatusChange}
                onToggleFeatured={handleToggleFeatured}
              />
            )}

            {/* Mobile card view — always show on mobile, optionally on desktop */}
            <div className={viewMode === 'cards' ? 'block' : 'md:hidden block'}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {paginatedEvents.map(event => (
                  <EventCard
                    key={event.id}
                    event={event}
                    channels={channels}
                    onEdit={openEditForm}
                    onDelete={handleDelete}
                    onDuplicate={handleDuplicate}
                    onStatusChange={handleStatusChange}
                    onToggleFeatured={handleToggleFeatured}
                  />
                ))}
              </div>
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between pt-4 border-t border-zinc-800/40">
                <span className="text-[10px] text-zinc-600">
                  Page {currentPage} of {totalPages}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                    className="px-3 py-1.5 rounded-lg border border-zinc-800 text-xs text-zinc-400 hover:text-white hover:border-zinc-600 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                  >
                    Previous
                  </button>
                  {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
                    const page = i + 1;
                    return (
                      <button
                        key={page}
                        onClick={() => setCurrentPage(page)}
                        className={`w-8 h-8 rounded-lg text-xs font-semibold transition-all ${
                          currentPage === page
                            ? 'bg-purple-600 text-white'
                            : 'text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200'
                        }`}
                      >
                        {page}
                      </button>
                    );
                  })}
                  {totalPages > 5 && <span className="text-zinc-600 text-xs px-1">…</span>}
                  <button
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages}
                    className="px-3 py-1.5 rounded-lg border border-zinc-800 text-xs text-zinc-400 hover:text-white hover:border-zinc-600 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
        </div>
      )}

      {/* Form Modal */}
      <EventFormModal
        isOpen={isFormOpen}
        editingId={editingId}
        formData={formData}
        channels={channels}
        playlists={playlists}
        onFormChange={setFormData}
        onSubmit={handleSubmit}
        onClose={closeForm}
      />
    </div>
  );
}
