'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Folder,
  Home,
  Plus,
  Loader2,
  AlertCircle,
  ChevronRight,
  Eye,
  EyeOff,
} from 'lucide-react';

import { api, type BrowseFsResult, type BrowseFsEntry } from '@/lib/api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

export type PickerMode = 'connect' | 'create';

type ConnectIntent = 'reconnect' | 'connect-init' | 'init-empty' | null;

export interface FolderPickerModalProps {
  open: boolean;
  onClose: () => void;
  mode: PickerMode;
  initialPath?: string;
  /**
   * connect mode: emits (absPath, intent).
   *   - 'reconnect'    — folder has .ludus/project.yaml
   *   - 'connect-init' — folder has engine marker, needs .ludus/ scaffold
   *   - 'init-empty'   — empty folder, needs .ludus/ + engine picked by user
   * create mode: emits (parentAbsPath, null).
   */
  onSelect: (absPath: string, intent: ConnectIntent) => void;
}

export function FolderPickerModal({
  open,
  onClose,
  mode,
  initialPath,
  onSelect,
}: FolderPickerModalProps) {
  const [data, setData] = useState<BrowseFsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [newFolderInput, setNewFolderInput] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [mkdirBusy, setMkdirBusy] = useState(false);

  const load = useCallback(
    async (path?: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.browseFs(path, showHidden);
        setData(res);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Browse failed');
      } finally {
        setLoading(false);
      }
    },
    [showHidden]
  );

  useEffect(() => {
    if (open) {
      setNewFolderInput(null);
      setNewFolderName('');
      void load(initialPath);
    }
  }, [open, initialPath, load]);

  const toggleHidden = useCallback(() => {
    setShowHidden((prev) => {
      const next = !prev;
      if (data) {
        // Re-fetch with the new flag. load() closure reads showHidden via
        // its own useCallback dep, which will be stale for one tick; pass
        // the flag explicitly by calling browseFs directly here.
        void (async () => {
          setLoading(true);
          setError(null);
          try {
            const res = await api.browseFs(data.path, next);
            setData(res);
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Browse failed');
          } finally {
            setLoading(false);
          }
        })();
      }
      return next;
    });
  }, [data]);

  const handleCreateSubfolder = useCallback(async () => {
    if (!data || !newFolderName.trim()) return;
    setMkdirBusy(true);
    setError(null);
    try {
      const { path } = await api.mkdir({ parent: data.path, name: newFolderName.trim() });
      setNewFolderInput(null);
      setNewFolderName('');
      await load(path);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'mkdir failed');
    } finally {
      setMkdirBusy(false);
    }
  }, [data, newFolderName, load]);

  const handleSelect = useCallback(() => {
    if (!data) return;
    if (mode === 'create') {
      onSelect(data.path, null);
      return;
    }
    // connect mode — figure out intent
    const intent: ConnectIntent = data.self.hasLudus
      ? 'reconnect'
      : data.self.hasMarker
        ? 'connect-init'
        : data.self.writable
          ? 'init-empty'
          : null;
    if (intent) onSelect(data.path, intent);
  }, [data, mode, onSelect]);

  // Button logic per mode
  let primaryLabel = 'Select';
  let primaryEnabled = false;
  let primaryHint: string | null = null;

  if (data) {
    if (mode === 'create') {
      primaryLabel = 'Select parent folder';
      primaryEnabled = data.self.writable;
      if (!primaryEnabled) {
        primaryHint = `Outside projects root (${data.projectsRoot}) — can't create here`;
      }
    } else {
      // connect
      if (data.self.hasLudus) {
        primaryLabel = 'Reconnect';
        primaryEnabled = true;
      } else if (data.self.hasMarker) {
        primaryLabel = `Connect & Initialize (${data.self.hasMarker})`;
        primaryEnabled = true;
      } else {
        primaryLabel = 'Initialize .ludus/ here';
        primaryEnabled = data.self.writable;
        if (!primaryEnabled) {
          primaryHint = `Empty folder outside projects root — move under ${data.projectsRoot} or set PROJECT_REPO_LOCAL_PATH in .env`;
        }
      }
    }
  }

  // Breadcrumb segments (clickable). Ensure a leading '/' marker as Home.
  const breadcrumbs: Array<{ label: string; path: string; isHome: boolean }> = [];
  if (data) {
    const browseRootCanon = data.browseRoot;
    // Always show a Home segment pointing at the browse root
    breadcrumbs.push({ label: '', path: browseRootCanon, isHome: true });
    if (data.path !== browseRootCanon) {
      const rel = data.path.startsWith(browseRootCanon + '/')
        ? data.path.slice(browseRootCanon.length + 1)
        : data.path;
      const segs = rel.split('/').filter(Boolean);
      let acc = browseRootCanon;
      for (const s of segs) {
        acc = `${acc}/${s}`;
        breadcrumbs.push({ label: s, path: acc, isHome: false });
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl w-[min(92vw,900px)]">
        <DialogHeader>
          <DialogTitle className="text-xl font-[var(--font-display)]">
            {mode === 'create' ? 'Choose parent folder' : 'Choose project folder'}
            <span className="italic text-[var(--burgundy)]">.</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-[var(--muted-foreground)]">
            {mode === 'create'
              ? 'Pick the folder where your new project directory will be created.'
              : 'Pick an existing repo to connect to Ludus.'}
          </DialogDescription>
        </DialogHeader>

        {/* Breadcrumb */}
        <div className="flex items-center gap-1 flex-wrap text-xs font-mono text-[var(--ink-2)] pb-2 border-b border-[var(--rule)]">
          {breadcrumbs.map((b, i) => (
            <button
              key={b.path}
              onClick={() => load(b.path)}
              className="inline-flex items-center gap-1 hover:text-[var(--burgundy)] transition-colors"
              disabled={loading}
            >
              {b.isHome ? (
                <Home className="size-3.5" />
              ) : (
                <>
                  <ChevronRight className="size-3 opacity-40" />
                  <span>{b.label}</span>
                </>
              )}
              {i === breadcrumbs.length - 1 && (
                <span className="ml-1 text-[var(--muted-foreground)] truncate max-w-[300px]">
                  {b.isHome ? data?.browseRoot : ''}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Error */}
        {error && (
          <div
            className="text-xs rounded-xs px-3 py-2 flex items-start gap-2"
            style={{
              color: 'var(--oxblood)',
              border: '1px solid color-mix(in oklch, var(--oxblood) 30%, transparent)',
              background: 'color-mix(in oklch, var(--oxblood) 8%, transparent)',
            }}
          >
            <AlertCircle className="size-3.5 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Entry list */}
        <div className="min-h-[300px] max-h-[50vh] overflow-y-auto rounded-xs border border-[var(--rule)] bg-[var(--surface)]">
          {loading && (
            <div className="flex items-center justify-center h-[200px] text-[var(--muted-foreground)]">
              <Loader2 className="size-4 animate-spin mr-2" />
              <span className="text-xs">Loading…</span>
            </div>
          )}
          {!loading && data && data.entries.length === 0 && (
            <div className="flex items-center justify-center h-[200px] text-[var(--muted-foreground)] text-xs">
              Empty folder
            </div>
          )}
          {!loading && data && data.entries.length > 0 && (
            <ul className="divide-y divide-[var(--rule)]">
              {data.entries.map((e) => (
                <EntryRow
                  key={e.name}
                  entry={e}
                  mode={mode}
                  onOpen={() => load(`${data.path}/${e.name}`)}
                />
              ))}
            </ul>
          )}
        </div>

        {/* Footer: hidden toggle + new folder (create mode) + truncation note */}
        <div className="flex items-center justify-between gap-3 text-xs text-[var(--muted-foreground)]">
          <div className="flex items-center gap-3">
            <button
              onClick={toggleHidden}
              className="inline-flex items-center gap-1.5 hover:text-[var(--ink-2)] transition-colors"
            >
              {showHidden ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
              <span>{showHidden ? 'Hide' : 'Show'} dotfiles</span>
            </button>
            {mode === 'create' && data?.self.writable && newFolderInput === null && (
              <button
                onClick={() => setNewFolderInput(data.path)}
                className="inline-flex items-center gap-1.5 hover:text-[var(--burgundy)] transition-colors"
              >
                <Plus className="size-3" />
                <span>New subfolder</span>
              </button>
            )}
          </div>
          {data?.truncated && (
            <span>
              Showing 500 of {data.totalCount}. Narrow by drilling into a subdir.
            </span>
          )}
        </div>

        {/* Inline new-subfolder input (create mode) */}
        {newFolderInput !== null && (
          <div className="flex items-center gap-2 pt-2 border-t border-[var(--rule)]">
            <Input
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="New folder name"
              className="flex-1 font-mono text-xs h-8"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleCreateSubfolder();
                if (e.key === 'Escape') {
                  setNewFolderInput(null);
                  setNewFolderName('');
                }
              }}
            />
            <Button
              size="sm"
              onClick={handleCreateSubfolder}
              disabled={mkdirBusy || !newFolderName.trim()}
            >
              {mkdirBusy ? <Loader2 className="size-3 animate-spin" /> : 'Create'}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setNewFolderInput(null);
                setNewFolderName('');
              }}
              disabled={mkdirBusy}
            >
              Cancel
            </Button>
          </div>
        )}

        {/* Primary action */}
        <div className="flex items-center justify-between pt-3 border-t border-[var(--rule-strong)]">
          <div className="text-xs text-[var(--muted-foreground)] max-w-md">
            {primaryHint}
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleSelect} disabled={!primaryEnabled}>
              {primaryLabel}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function EntryRow({
  entry,
  mode,
  onOpen,
}: {
  entry: BrowseFsEntry;
  mode: PickerMode;
  onOpen: () => void;
}) {
  const dimmed = mode === 'create' && !entry.writable;
  return (
    <li>
      <button
        onClick={onOpen}
        className={`w-full flex items-center gap-3 px-3 py-2 text-xs text-left hover:bg-[var(--surface-alt,var(--surface))] transition-colors ${
          dimmed ? 'opacity-50' : ''
        }`}
        title={dimmed ? 'Outside projects root — not writable' : undefined}
      >
        <Folder className="size-4 text-[var(--ink-2)] shrink-0" />
        <span className="font-mono text-[var(--ink)] flex-1 truncate">{entry.name}</span>
        <div className="flex items-center gap-1.5 shrink-0">
          {entry.hasLudus && (
            <span
              className="inline-flex items-center rounded-full px-2 py-0.5 text-[9px] uppercase tracking-[0.08em] font-mono"
              style={{
                background: 'color-mix(in oklch, var(--burgundy) 12%, transparent)',
                color: 'var(--burgundy)',
                border: '1px solid color-mix(in oklch, var(--burgundy) 30%, transparent)',
              }}
            >
              .ludus
            </span>
          )}
          {entry.hasMarker && (
            <span
              className="inline-flex items-center rounded-full px-2 py-0.5 text-[9px] uppercase tracking-[0.08em] font-mono text-[var(--ink-2)] border border-[var(--rule-strong)] bg-[var(--paper)]"
            >
              {entry.hasMarker}
            </span>
          )}
        </div>
      </button>
    </li>
  );
}
