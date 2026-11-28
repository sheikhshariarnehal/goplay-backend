'use client';

import React from 'react';
import { Calendar, Plus, Radio, Clock, CheckCircle, RefreshCw } from 'lucide-react';

interface EventHeaderProps {
  liveCount: number;
  upcomingCount: number;
  endedCount: number;
  customCount: number;
  feedLoading: boolean;
  onRefreshFeed: () => void;
  onScheduleNew: () => void;
}

export default function EventHeader({
  liveCount,
  upcomingCount,
  endedCount,
  customCount,
  feedLoading,
  onRefreshFeed,
  onScheduleNew,
}: EventHeaderProps) {
  return (
    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
      <div>
        <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-purple-500/10 border border-purple-500/20">
            <Calendar className="text-purple-400 w-5 h-5" />
          </div>
          Sports Matches
        </h1>
        <div className="flex flex-wrap items-center gap-4 mt-2 tabular-nums">
          <span className="inline-flex items-center gap-1.5 text-xs text-red-400 font-semibold">
            <Radio className="w-3.5 h-3.5" />
            {liveCount} Live
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs text-blue-400">
            <Clock className="w-3.5 h-3.5" />
            {upcomingCount} Upcoming
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
            <CheckCircle className="w-3.5 h-3.5" />
            {endedCount} Ended
          </span>
          {customCount > 0 && (
            <span className="text-xs text-zinc-500">
              · {customCount} Custom DB
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={onRefreshFeed}
          disabled={feedLoading}
          className="flex items-center gap-2 px-3.5 py-2.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 rounded-xl text-sm font-medium transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${feedLoading ? 'animate-spin text-purple-400' : ''}`} />
          Refresh Feed
        </button>
        <button
          type="button"
          onClick={onScheduleNew}
          className="flex items-center gap-2 px-4 py-2.5 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-sm font-semibold transition-colors shadow-sm"
        >
          <Plus className="w-4 h-4" />
          Schedule Match
        </button>
      </div>
    </div>
  );
}
