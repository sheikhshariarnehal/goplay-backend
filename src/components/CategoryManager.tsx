'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createAdminSupabaseClient, bumpChannelsVersion } from '../utils/supabase';
import { previewCategoryM3uUrl } from '../utils/m3u-preview';
import CategoryEditorModal, { type CategoryData } from './livetv/CategoryEditorModal';
import {
  Plus, Edit2, Trash2, Search, Layers, GripVertical,
  AlertCircle, Radio, Loader2, CheckCircle2, ExternalLink, Copy, Check
} from 'lucide-react';

interface CategoryManagerProps {
  adminToken: string;
  onRefreshStats: () => void;
}

type SourceFilter = 'all' | 'active' | 'inactive' | 'm3u' | 'custom';

export default function CategoryManager({ adminToken, onRefreshStats }: CategoryManagerProps) {
  const [categories, setCategories] = useState<CategoryData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Search & filter
  const [searchTerm, setSearchTerm] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');

  // Editor modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CategoryData | null>(null);

  // Quick row actions state
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [testingRowId, setTestingRowId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Drag and drop state
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const originalCategoriesRef = useRef<CategoryData[]>([]);

  const supabaseAdmin = useMemo(() => createAdminSupabaseClient(adminToken), [adminToken]);

  const showNotification = useCallback((type: 'success' | 'error', msg: string) => {
    if (type === 'success') {
      setSuccess(msg);
      setTimeout(() => setSuccess(null), 3200);
    } else {
      setError(msg);
      setTimeout(() => setError(null), 4200);
    }
  }, []);

  const fetchCategories = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const { data, error: fetchErr } = await supabaseAdmin
        .from('categories')
        .select('*')
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true });

      if (fetchErr) throw fetchErr;
      setCategories(data || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch categories');
    } finally {
      setLoading(false);
    }
  }, [supabaseAdmin]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { data, error: fetchErr } = await supabaseAdmin
          .from('categories')
          .select('*')
          .order('sort_order', { ascending: true })
          .order('id', { ascending: true });

        if (cancelled) return;
        if (fetchErr) throw fetchErr;
        setCategories(data || []);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to fetch categories');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [supabaseAdmin]);

  const isM3uCategory = (cat: CategoryData) =>
    cat.type === 'm3u' || Boolean(cat.m3u_url && cat.m3u_url.trim());

  const statsSummary = useMemo(() => {
    let activeCount = 0;
    let m3uCount = 0;
    for (const c of categories) {
      if (c.active !== false) activeCount++;
      if (isM3uCategory(c)) m3uCount++;
    }
    return {
      total: categories.length,
      active: activeCount,
      inactive: categories.length - activeCount,
      m3u: m3uCount,
      custom: categories.length - m3uCount,
    };
  }, [categories]);

  const filteredCategories = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return categories.filter((cat) => {
      if (sourceFilter === 'active' && cat.active === false) return false;
      if (sourceFilter === 'inactive' && cat.active !== false) return false;
      if (sourceFilter === 'm3u' && !isM3uCategory(cat)) return false;
      if (sourceFilter === 'custom' && isM3uCategory(cat)) return false;

      if (!q) return true;
      return (
        cat.name.toLowerCase().includes(q) ||
        cat.id.toLowerCase().includes(q) ||
        (cat.m3u_url || '').toLowerCase().includes(q)
      );
    });
  }, [categories, searchTerm, sourceFilter]);

  const canReorder = !searchTerm.trim() && sourceFilter === 'all';

  const handleSaveCategory = async (catData: CategoryData) => {
    const payload = {
      id: catData.id,
      name: catData.name,
      icon: catData.icon ?? null,
      icon_url: catData.icon_url ?? null,
      type: catData.type || 'custom',
      playz_endpoint: catData.type === 'custom' ? (catData.playz_endpoint || null) : null,
      m3u_url: catData.type === 'm3u' ? (catData.m3u_url || null) : null,
      sort_order: Number(catData.sort_order) || (editingCategory ? catData.sort_order : categories.length + 1),
      active: catData.active,
    };

    const { error: upsertErr } = await supabaseAdmin
      .from('categories')
      .upsert(payload, { onConflict: 'id' });

    if (upsertErr) throw upsertErr;

    await bumpChannelsVersion(supabaseAdmin);
    showNotification(
      'success',
      editingCategory ? `Category "${catData.name}" updated` : `Category "${catData.name}" created`
    );
    await fetchCategories();
    onRefreshStats();
  };

  const handleToggleActive = async (cat: CategoryData) => {
    const nextActive = cat.active === false;
    try {
      setTogglingId(cat.id);
      const { error: updateErr } = await supabaseAdmin
        .from('categories')
        .update({ active: nextActive })
        .eq('id', cat.id);

      if (updateErr) throw updateErr;

      await bumpChannelsVersion(supabaseAdmin);
      setCategories((prev) =>
        prev.map((c) => (c.id === cat.id ? { ...c, active: nextActive } : c))
      );
      onRefreshStats();
    } catch (err) {
      showNotification('error', err instanceof Error ? err.message : 'Failed to update status');
    } finally {
      setTogglingId(null);
    }
  };

  const handleTestRowM3u = async (cat: CategoryData) => {
    const url = cat.m3u_url?.trim();
    if (!url) return;
    try {
      setTestingRowId(cat.id);
      const preview = await previewCategoryM3uUrl(url, adminToken);
      showNotification(
        'success',
        `${cat.name}: ${preview.groupedCount} channels (${preview.rawCount} stream URLs)`
      );
    } catch (err) {
      showNotification('error', err instanceof Error ? err.message : 'Failed to test M3U link');
    } finally {
      setTestingRowId(null);
    }
  };

  const handleCopyM3uUrl = async (cat: CategoryData) => {
    const url = cat.m3u_url?.trim();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(cat.id);
      setTimeout(() => setCopiedId((prev) => (prev === cat.id ? null : prev)), 1500);
    } catch {
      showNotification('error', 'Could not copy M3U URL');
    }
  };

  const handleDelete = async (cat: CategoryData) => {
    if (!confirm(`Delete "${cat.name}"? Any database channels assigned to this category will also be deleted.`)) {
      return;
    }

    try {
      const { error: channelsDeleteErr } = await supabaseAdmin
        .from('channels')
        .delete()
        .eq('category', cat.id);
      if (channelsDeleteErr) throw channelsDeleteErr;

      const { error: deleteErr } = await supabaseAdmin
        .from('categories')
        .delete()
        .eq('id', cat.id);
      if (deleteErr) throw deleteErr;

      await bumpChannelsVersion(supabaseAdmin);
      showNotification('success', `Deleted "${cat.name}"`);
      setSelectedCategoryIds((prev) => prev.filter((id) => id !== cat.id));
      fetchCategories();
      onRefreshStats();
    } catch (err) {
      showNotification('error', err instanceof Error ? err.message : 'Failed to delete category');
    }
  };

  const handleSelectRow = (id: string) => {
    setSelectedCategoryIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAll = () => {
    const visibleIds = filteredCategories.map((cat) => cat.id);
    const allSelected =
      visibleIds.length > 0 && visibleIds.every((id) => selectedCategoryIds.includes(id));

    if (allSelected) {
      setSelectedCategoryIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedCategoryIds((prev) => {
        const others = prev.filter((id) => !visibleIds.includes(id));
        return [...others, ...visibleIds];
      });
    }
  };

  const handleBulkDelete = async () => {
    const count = selectedCategoryIds.length;
    if (!confirm(`Delete ${count} selected categories and their associated database channels?`)) {
      return;
    }

    try {
      setLoading(true);
      const { error: channelsDeleteErr } = await supabaseAdmin
        .from('channels')
        .delete()
        .in('category', selectedCategoryIds);
      if (channelsDeleteErr) throw channelsDeleteErr;

      const { error: deleteErr } = await supabaseAdmin
        .from('categories')
        .delete()
        .in('id', selectedCategoryIds);
      if (deleteErr) throw deleteErr;

      await bumpChannelsVersion(supabaseAdmin);
      showNotification('success', `${count} categories deleted`);
      setSelectedCategoryIds([]);
      fetchCategories();
      onRefreshStats();
    } catch (err) {
      showNotification('error', err instanceof Error ? err.message : 'Failed to delete categories');
    } finally {
      setLoading(false);
    }
  };

  const handleBulkActiveChange = async (value: boolean) => {
    const count = selectedCategoryIds.length;
    try {
      setLoading(true);
      const { error: updateErr } = await supabaseAdmin
        .from('categories')
        .update({ active: value })
        .in('id', selectedCategoryIds);
      if (updateErr) throw updateErr;

      await bumpChannelsVersion(supabaseAdmin);
      showNotification('success', `Updated ${count} categories to ${value ? 'Active' : 'Inactive'}`);
      setSelectedCategoryIds([]);
      fetchCategories();
      onRefreshStats();
    } catch (err) {
      showNotification('error', err instanceof Error ? err.message : 'Failed to update categories');
    } finally {
      setLoading(false);
    }
  };

  const handleDragStart = (e: React.DragEvent, index: number) => {
    if (!canReorder) {
      e.preventDefault();
      showNotification('error', 'Clear search and filters to reorder categories');
      return;
    }
    originalCategoriesRef.current = [...categories];
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) return;

    const updated = [...categories];
    const [draggedItem] = updated.splice(draggedIndex, 1);
    updated.splice(index, 0, draggedItem);

    setCategories(
      updated.map((cat, idx) => ({
        ...cat,
        sort_order: idx + 1,
      }))
    );
    setDraggedIndex(index);
  };

  const handleDragEnd = async () => {
    if (draggedIndex === null) return;
    setDraggedIndex(null);

    const changed = categories.filter((cat) => {
      const original = originalCategoriesRef.current.find((orig) => orig.id === cat.id);
      return !original || original.sort_order !== cat.sort_order;
    });

    if (changed.length === 0) return;

    try {
      setLoading(true);
      const { error: upsertErr } = await supabaseAdmin.from('categories').upsert(
        changed.map((cat) => ({
          id: cat.id,
          name: cat.name,
          icon: cat.icon ?? null,
          icon_url: cat.icon_url ?? null,
          type: cat.type || 'custom',
          playz_endpoint: cat.playz_endpoint ?? null,
          m3u_url: cat.m3u_url ?? null,
          sort_order: cat.sort_order,
          active: cat.active,
        }))
      );
      if (upsertErr) throw upsertErr;

      await bumpChannelsVersion(supabaseAdmin);
      showNotification('success', 'Category order saved');
      fetchCategories();
      onRefreshStats();
    } catch (err) {
      showNotification('error', err instanceof Error ? err.message : 'Failed to save category order');
      fetchCategories();
    } finally {
      setLoading(false);
    }
  };

  const filterTabs: Array<{ id: SourceFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: statsSummary.total },
    { id: 'active', label: 'Active', count: statsSummary.active },
    { id: 'inactive', label: 'Inactive', count: statsSummary.inactive },
    { id: 'm3u', label: 'Direct M3U', count: statsSummary.m3u },
    { id: 'custom', label: 'Custom DB', count: statsSummary.custom },
  ];

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-purple-500/15 border border-purple-500/25 flex items-center justify-center text-purple-400">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                Categories
              </h1>
              <p className="text-xs text-zinc-400 tabular-nums">
                {statsSummary.total} total · {statsSummary.active} active · {statsSummary.m3u} direct M3U
              </p>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setEditingCategory(null);
            setIsModalOpen(true);
          }}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-sm font-semibold transition shadow-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400"
        >
          <Plus className="w-4 h-4" />
          <span>Add Category</span>
        </button>
      </div>

      {/* Inline Feedback Banners */}
      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl bg-rose-950/50 border border-rose-800/60 text-rose-200 text-sm flex items-center gap-2.5 animate-fadeIn"
        >
          <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl bg-emerald-950/50 border border-emerald-800/60 text-emerald-200 text-sm flex items-center gap-2.5 animate-fadeIn"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {/* Main Directory Surface */}
      <div className="rounded-2xl bg-zinc-900/75 border border-zinc-800/90 overflow-hidden">
        {/* Search & Filter Toolbar */}
        <div className="p-4 border-b border-zinc-800/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
            <input
              type="text"
              placeholder="Search name, slug, or M3U URL..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-4 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-purple-500 transition"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5 lg:pb-0">
            {filterTabs.map((tab) => {
              const active = sourceFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSourceFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap flex items-center gap-1.5 cursor-pointer tabular-nums ${
                    active
                      ? 'bg-zinc-100 text-zinc-950 font-semibold'
                      : 'bg-zinc-950/70 text-zinc-400 hover:text-zinc-200 border border-zinc-800/80'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`text-[11px] ${
                      active ? 'text-zinc-600' : 'text-zinc-500'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Contextual Bulk Action Bar */}
        {selectedCategoryIds.length > 0 && (
          <div className="px-4 py-2.5 bg-purple-950/30 border-b border-purple-500/30 flex flex-wrap items-center justify-between gap-3 animate-fadeIn">
            <span className="text-xs font-semibold text-purple-200 tabular-nums">
              {selectedCategoryIds.length} selected
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleBulkActiveChange(true)}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 text-xs font-medium transition cursor-pointer"
              >
                Activate
              </button>
              <button
                type="button"
                onClick={() => handleBulkActiveChange(false)}
                className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-xs font-medium transition cursor-pointer"
              >
                Deactivate
              </button>
              <button
                type="button"
                onClick={handleBulkDelete}
                className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </div>
          </div>
        )}

        {/* Content Body */}
        {loading ? (
          <div className="py-14 text-center text-zinc-400 text-sm flex flex-col items-center gap-2.5">
            <Loader2 className="w-5 h-5 animate-spin text-purple-400" />
            <span>Loading categories...</span>
          </div>
        ) : filteredCategories.length === 0 ? (
          <div className="py-14 px-4 text-center space-y-2">
            <Layers className="w-8 h-8 text-zinc-600 mx-auto" />
            <p className="text-sm font-medium text-zinc-300">No matching categories</p>
            <p className="text-xs text-zinc-500">
              Try adjusting your search or filter, or create a new category.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table (6 scannable columns, zero horizontal scroll) */}
            <div className="hidden md:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-zinc-800/80 text-zinc-500 text-[11px] uppercase tracking-wider bg-zinc-950/40">
                    <th className="py-3 pl-4 pr-2 w-14">
                      <input
                        type="checkbox"
                        aria-label="Select all visible categories"
                        checked={
                          filteredCategories.length > 0 &&
                          filteredCategories.every((cat) => selectedCategoryIds.includes(cat.id))
                        }
                        onChange={handleSelectAll}
                        className="rounded border-zinc-700 bg-zinc-950 text-purple-600 focus:ring-purple-500 cursor-pointer"
                      />
                    </th>
                    <th className="py-3 px-2 w-14">Order</th>
                    <th className="py-3 px-3">Category</th>
                    <th className="py-3 px-3">Source &amp; M3U Link</th>
                    <th className="py-3 px-3 w-28">Status</th>
                    <th className="py-3 pl-3 pr-4 w-28 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {filteredCategories.map((category) => {
                    const absoluteIndex = categories.findIndex((c) => c.id === category.id);
                    const isM3u = isM3uCategory(category);
                    const isActive = category.active !== false;
                    const isTesting = testingRowId === category.id;

                    return (
                      <tr
                        key={category.id}
                        draggable={canReorder}
                        onDragStart={(e) => handleDragStart(e, absoluteIndex)}
                        onDragOver={(e) => handleDragOver(e, absoluteIndex)}
                        onDragEnd={handleDragEnd}
                        className={`hover:bg-zinc-800/35 transition-colors ${
                          draggedIndex === absoluteIndex ? 'opacity-40 bg-zinc-800/50' : ''
                        }`}
                      >
                        <td className="py-3 pl-4 pr-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`${
                                canReorder
                                  ? 'text-zinc-600 hover:text-zinc-300 cursor-grab active:cursor-grabbing'
                                  : 'text-zinc-800 cursor-not-allowed'
                              }`}
                              title={canReorder ? 'Drag to reorder' : 'Clear filters to reorder'}
                            >
                              <GripVertical className="w-4 h-4" />
                            </span>
                            <input
                              type="checkbox"
                              aria-label={`Select ${category.name}`}
                              checked={selectedCategoryIds.includes(category.id)}
                              onChange={() => handleSelectRow(category.id)}
                              className="rounded border-zinc-700 bg-zinc-950 text-purple-600 focus:ring-purple-500 cursor-pointer"
                            />
                          </div>
                        </td>

                        <td className="py-3 px-2 font-mono text-xs text-zinc-400 tabular-nums">
                          {category.sort_order}
                        </td>

                        <td className="py-3 px-3">
                          <div className="flex items-center gap-3 min-w-0">
                            {category.icon_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={category.icon_url}
                                alt={category.name}
                                className="w-9 h-9 rounded-xl object-cover bg-zinc-800 border border-zinc-700/70 flex-shrink-0"
                                onError={(e) => {
                                  (e.target as HTMLElement).style.display = 'none';
                                }}
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-xl bg-zinc-800 border border-zinc-700/70 flex items-center justify-center text-xs font-bold text-zinc-300 flex-shrink-0">
                                {category.name.slice(0, 2).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-semibold text-white truncate">
                                {category.name}
                              </div>
                              <div className="flex items-center gap-2 text-[11px] text-zinc-500 font-mono">
                                <span className="truncate">{category.id}</span>
                                {category.icon && (
                                  <span className="text-zinc-600">· {category.icon}</span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-3 max-w-sm">
                          {isM3u ? (
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-950/80 border border-sky-500/30 text-sky-300 text-[11px] font-semibold flex-shrink-0">
                                <Radio className="w-3 h-3" />
                                M3U
                              </span>
                              <span
                                className="font-mono text-xs text-zinc-300 truncate"
                                title={category.m3u_url || ''}
                              >
                                {category.m3u_url}
                              </span>
                              <div className="flex items-center gap-1 flex-shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleTestRowM3u(category)}
                                  disabled={isTesting}
                                  className="px-2 py-1 rounded-md bg-sky-600/20 hover:bg-sky-600/35 border border-sky-500/30 text-sky-300 text-[11px] font-semibold transition cursor-pointer disabled:opacity-50"
                                  title="Test M3U playlist"
                                >
                                  {isTesting ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    'Test'
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCopyM3uUrl(category)}
                                  className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 transition cursor-pointer"
                                  title="Copy M3U URL"
                                >
                                  {copiedId === category.id ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                {category.m3u_url && (
                                  <a
                                    href={category.m3u_url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="p-1 rounded-md text-zinc-400 hover:text-sky-300 hover:bg-zinc-800 transition"
                                    title="Open M3U URL"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                )}
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="px-2 py-0.5 rounded-md bg-zinc-800/80 border border-zinc-700/70 text-zinc-300 text-[11px] font-medium flex-shrink-0">
                                Custom DB
                              </span>
                              {category.playz_endpoint && (
                                <span
                                  className="font-mono text-xs text-zinc-500 truncate"
                                  title={category.playz_endpoint}
                                >
                                  {category.playz_endpoint}
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3">
                          <button
                            type="button"
                            onClick={() => handleToggleActive(category)}
                            disabled={togglingId === category.id}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition cursor-pointer disabled:opacity-50 ${
                              isActive
                                ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/50 hover:bg-emerald-900/50'
                                : 'bg-zinc-900 text-zinc-400 border-zinc-700 hover:text-zinc-200'
                            }`}
                            title="Click to toggle visibility"
                          >
                            {isActive ? 'Active' : 'Inactive'}
                          </button>
                        </td>

                        <td className="py-3 pl-3 pr-4 text-right">
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCategory(category);
                                setIsModalOpen(true);
                              }}
                              className="p-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-800 transition cursor-pointer"
                              title="Edit category"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(category)}
                              className="p-2 rounded-lg bg-zinc-950 hover:bg-rose-950/60 text-zinc-400 hover:text-rose-300 border border-zinc-800 hover:border-rose-800/60 transition cursor-pointer"
                              title="Delete category"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-zinc-800/70">
              {filteredCategories.map((category) => {
                const isM3u = isM3uCategory(category);
                const isActive = category.active !== false;
                const isTesting = testingRowId === category.id;

                return (
                  <div key={category.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          aria-label={`Select ${category.name}`}
                          checked={selectedCategoryIds.includes(category.id)}
                          onChange={() => handleSelectRow(category.id)}
                          className="rounded border-zinc-700 bg-zinc-950 text-purple-600 focus:ring-purple-500 cursor-pointer"
                        />
                        {category.icon_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={category.icon_url}
                            alt={category.name}
                            className="w-9 h-9 rounded-xl object-cover bg-zinc-800 border border-zinc-700/70 flex-shrink-0"
                            onError={(e) => {
                              (e.target as HTMLElement).style.display = 'none';
                            }}
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-xl bg-zinc-800 border border-zinc-700/70 flex items-center justify-center text-xs font-bold text-zinc-300 flex-shrink-0">
                            {category.name.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold text-white text-sm truncate">
                            {category.name}
                          </div>
                          <div className="text-[11px] text-zinc-500 font-mono truncate">
                            {category.id} · #{category.sort_order}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleActive(category)}
                          disabled={togglingId === category.id}
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border cursor-pointer ${
                            isActive
                              ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/50'
                              : 'bg-zinc-900 text-zinc-400 border-zinc-700'
                          }`}
                        >
                          {isActive ? 'Active' : 'Inactive'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCategory(category);
                            setIsModalOpen(true);
                          }}
                          className="p-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-300 cursor-pointer"
                          title="Edit"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(category)}
                          className="p-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-rose-400 cursor-pointer"
                          title="Delete"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {isM3u ? (
                      <div className="pl-7 flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="px-1.5 py-0.5 rounded bg-sky-950/80 border border-sky-500/30 text-sky-300 text-[10px] font-bold flex-shrink-0">
                            M3U
                          </span>
                          <span className="font-mono text-zinc-400 truncate">
                            {category.m3u_url}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleTestRowM3u(category)}
                          disabled={isTesting}
                          className="px-2 py-1 rounded bg-sky-600/20 border border-sky-500/30 text-sky-300 text-[11px] font-semibold flex-shrink-0 cursor-pointer"
                        >
                          {isTesting ? '...' : 'Test'}
                        </button>
                      </div>
                    ) : (
                      <div className="pl-7 text-xs text-zinc-500">
                        Custom DB{category.playz_endpoint ? ` · ${category.playz_endpoint}` : ''}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* Footer Reorder Hint */}
        {!loading && filteredCategories.length > 0 && (
          <div className="px-4 py-2.5 border-t border-zinc-800/70 bg-zinc-950/30 text-[11px] text-zinc-500 flex items-center justify-between">
            <span>
              {canReorder
                ? 'Drag row handles to change category order'
                : 'Clear search and filters to reorder categories'}
            </span>
            <span className="tabular-nums">
              Showing {filteredCategories.length} of {categories.length}
            </span>
          </div>
        )}
      </div>

      {/* Unified Category Editor Modal */}
      <CategoryEditorModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={handleSaveCategory}
        initialData={editingCategory}
        existingIds={categories.map((c) => c.id)}
        adminToken={adminToken}
      />
    </div>
  );
}
