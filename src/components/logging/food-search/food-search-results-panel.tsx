'use client';

import React, { type RefObject } from 'react';
import { Globe, Loader2, Search, X } from 'lucide-react';
import { FoodRowSkeleton } from '@/components/ui/skeleton';
import type { SearchableEntry } from '@/lib/foods/search-history';
import { FoodSearchRow } from './food-search-row';

export const HISTORY_TABS = [
  { id: 'recents', label: 'Recents' },
  { id: 'frequent', label: 'Frequent' },
  { id: 'pinned', label: 'Pinned' },
] as const;

export type HistoryTab = (typeof HISTORY_TABS)[number]['id'];

export interface FoodSearchResultsPanelProps {
  query: string;
  trimmedQuery: string;
  normalizedQuery: string;
  activeTab: HistoryTab;
  onlineSearchEnabled: boolean;
  isOnlineLoading: boolean;
  isCatalogPending: boolean;
  onlineError: string | null;
  hasOnlineCache: boolean;
  displayedEntries: SearchableEntry[];
  effectiveHighlightedIndex: number;
  pinnedIdSet: Set<string>;
  resultsContainerRef: RefObject<HTMLDivElement | null>;
  onQueryChange: (val: string) => void;
  onSelectTab: (tab: HistoryTab) => void;
  onRetryOnlineSearch: () => void;
  onTriggerOnlineSearch: () => void;
  onSelectEntry: (entry: SearchableEntry) => void;
  onTogglePin: (e: React.MouseEvent, entry: SearchableEntry) => void;
  onQuickLog: (e: React.MouseEvent, entry: SearchableEntry) => void;
}

export function FoodSearchResultsPanel({
  query,
  trimmedQuery,
  activeTab,
  onlineSearchEnabled,
  isOnlineLoading,
  isCatalogPending,
  onlineError,
  hasOnlineCache,
  displayedEntries,
  effectiveHighlightedIndex,
  pinnedIdSet,
  resultsContainerRef,
  onQueryChange,
  onSelectTab,
  onRetryOnlineSearch,
  onTriggerOnlineSearch,
  onSelectEntry,
  onTogglePin,
  onQuickLog,
}: FoodSearchResultsPanelProps) {
  return (
    <div className="pt-3 flex-1 flex flex-col min-h-0 space-y-2.5">
      <div className="relative shrink-0">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input
          type="text"
          aria-label="Search foods"
          placeholder="Search foods, brands, or staples..."
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          autoFocus
          className="w-full pl-9 pr-8 py-2 text-base sm:text-sm rounded-xl bg-surface-sub border border-border focus:ring-2 focus:ring-ring text-foreground placeholder:text-muted-foreground/50 transition-shadow"
        />
        {query && (
          <button
            type="button"
            onClick={() => onQueryChange('')}
            aria-label="Clear search query"
            className="touch-target absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {!trimmedQuery && (
        <div role="tablist" aria-label="Food history tabs" className="shrink-0 grid grid-cols-3 gap-1 p-1 rounded-xl bg-surface-sub border border-border">
          {HISTORY_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => onSelectTab(tab.id)}
              className={`tactile-press py-1.5 px-2.5 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === tab.id ? 'bg-foreground text-background shadow-xs' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {onlineSearchEnabled && trimmedQuery && (isOnlineLoading || onlineError) && (
        <div className="flex items-center gap-1.5 px-1 text-[11px]">
          {isOnlineLoading ? (
            <>
              <Loader2 className="w-3 h-3 animate-spin text-[var(--macro-calories)] shrink-0" aria-hidden="true" />
              <span className="text-muted-foreground">Searching online food databases...</span>
            </>
          ) : (
            <div className="flex items-center justify-between gap-2 w-full">
              <span className="text-[var(--neutral-over)]">{onlineError}</span>
              <button
                type="button"
                onClick={onRetryOnlineSearch}
                className="tactile-press shrink-0 px-2 py-0.5 rounded-full bg-surface-sub border border-border text-[11px] font-semibold text-foreground hover:bg-surface-elevated"
              >
                Retry
              </button>
            </div>
          )}
        </div>
      )}

      <div
        ref={resultsContainerRef}
        data-testid="food-search-results"
        className="modal-viewport-scroll flex-1 overflow-y-auto overscroll-contain space-y-1.5 min-h-0 sm:min-h-[280px] sm:max-h-[420px] pr-0.5"
      >
        {displayedEntries.length > 0 ? (
          <>
            {displayedEntries.map((entry, idx) => {
              const pinKey = `${entry.kind}:${entry.kind === 'recipe' ? entry.recipe.id : entry.food.id}`;
              return (
                <FoodSearchRow
                  key={pinKey}
                  entry={entry}
                  index={idx}
                  isHighlighted={effectiveHighlightedIndex === idx}
                  isPinned={pinnedIdSet.has(pinKey)}
                  animateEntry={!trimmedQuery}
                  onSelect={onSelectEntry}
                  onTogglePin={onTogglePin}
                  onQuickLog={onQuickLog}
                />
              );
            })}
            {onlineSearchEnabled && trimmedQuery && !isOnlineLoading && !hasOnlineCache && (
              <div className="pt-1.5 pb-1">
                <button
                  type="button"
                  onClick={onTriggerOnlineSearch}
                  className="tactile-press w-full py-2 px-3 rounded-xl bg-surface-sub border border-border hover:bg-accent hover:border-border-focus text-xs font-semibold text-foreground flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Globe className="w-3.5 h-3.5 text-[var(--macro-calories)]" aria-hidden="true" />
                  <span>Search online</span>
                </button>
              </div>
            )}
          </>
        ) : isOnlineLoading || isCatalogPending ? (
          <FoodRowSkeleton count={4} />
        ) : (
          <div className="py-10 text-center text-muted-foreground text-xs flex flex-col items-center gap-2.5">
            <svg width="36" height="36" viewBox="0 0 36 36" fill="none" aria-hidden="true" className="text-muted-foreground/45">
              <circle cx="16" cy="16" r="10" stroke="currentColor" strokeWidth="1.5" />
              <path d="M23.5 23.5L31 31" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            <p>
              {trimmedQuery
                ? onlineSearchEnabled
                  ? 'No matching foods found.'
                  : 'No matching offline foods found. Online food search is paused in Local-Only Mode (you can enable it anytime in Settings).'
                : activeTab === 'pinned'
                  ? 'No pinned foods or recipes yet. Tap the pin button on any item to save it here.'
                  : activeTab === 'frequent'
                    ? 'No frequent logs in the last 60 days yet.'
                    : onlineSearchEnabled
                      ? 'Search offline catalog, regional foods, or online databases above.'
                      : 'Search your offline catalog and custom foods above.'}
            </p>
            {onlineSearchEnabled && trimmedQuery && !hasOnlineCache && (
              <button
                type="button"
                onClick={onTriggerOnlineSearch}
                className="tactile-press mt-1 py-1.5 px-3.5 rounded-full bg-surface-sub border border-border hover:bg-accent text-xs font-semibold text-foreground inline-flex items-center gap-1.5"
              >
                <Globe className="w-3.5 h-3.5 text-[var(--macro-calories)]" aria-hidden="true" />
                <span>Search online</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
