'use client';

import { useEffect } from 'react';

export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Dashboard Error:', error);
  }, [error]);

  return (
    <div className="min-h-[400px] flex flex-col items-center justify-center p-6 text-center">
      <div className="max-w-md w-full bg-zinc-900 border border-zinc-800 rounded-2xl p-6 space-y-4">
        <div className="w-12 h-12 rounded-full bg-red-500/10 border border-red-500/20 text-red-400 mx-auto flex items-center justify-center text-xl font-bold">
          !
        </div>
        <h2 className="text-lg font-bold text-white">Failed to load content</h2>
        <p className="text-xs text-zinc-400 font-mono break-words">
          {error?.message || 'An error occurred while loading this view.'}
        </p>
        <button
          onClick={() => reset()}
          className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold transition-all"
        >
          Retry
        </button>
      </div>
    </div>
  );
}
