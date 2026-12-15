'use client';

import { useCallback, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Wand2,
  Link as LinkIcon,
  RefreshCw,
  FolderOpen,
  Check,
  Copy,
  ExternalLink,
} from 'lucide-react';

import { api, type InitProjectResult, type InitProjectRequest } from '@/lib/api';
import { useProject } from '@/hooks/use-project';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  FolderPickerModal,
  type PickerMode,
} from '@/components/setup/folder-picker-modal';

// ─── Engine templates ───────────────────────────────────────────────

type EngineKey = 'Godot' | 'Rust' | 'Node' | 'Go' | 'Python' | 'Empty';

interface EngineTemplate {
  label: string;
  engine: string;
  language: string;
  testRunner?: string;
}

const ENGINE_TEMPLATES: Record<EngineKey, EngineTemplate> = {
  Godot: { label: 'Godot', engine: 'Godot', language: 'GDScript', testRunner: 'GUT' },
  Rust: { label: 'Rust', engine: 'Rust', language: 'Rust', testRunner: 'cargo-test' },
  Node: { label: 'Node / TypeScript', engine: 'Node', language: 'TypeScript', testRunner: 'vitest' },
  Go: { label: 'Go', engine: 'Go', language: 'Go', testRunner: 'go-test' },
  Python: { label: 'Python', engine: 'Python', language: 'Python', testRunner: 'pytest' },
  Empty: { label: 'Empty / other', engine: 'Unknown', language: 'Unknown' },
};

interface NextStep {
  text: string;
  command?: string;
}

const NEXT_STEPS: Record<EngineKey, NextStep[]> = {
  Godot: [
    { text: 'Open Godot 4.x Project Manager' },
    { text: 'Click + New (not Import — Import needs an existing project.godot)' },
    { text: 'Set Project Path to this folder, then click Create & Edit' },
    { text: 'Godot scaffolds project.godot, icon.svg, and .godot/ for you' },
    { text: 'Come back here and click Reload' },
  ],
  Rust: [
    { text: 'cd into the project folder', command: 'cd {PATH}' },
    { text: 'Initialize a Cargo project', command: 'cargo init .' },
    { text: 'Come back here and click Reload' },
  ],
  Node: [
    { text: 'cd into the project folder', command: 'cd {PATH}' },
    { text: 'Initialize a Node project', command: 'npm init -y' },
    { text: 'Come back here and click Reload' },
  ],
  Go: [
    { text: 'cd into the project folder', command: 'cd {PATH}' },
    { text: 'Initialize a Go module (pick a module name)', command: 'go mod init example.com/my-project' },
    { text: 'Come back here and click Reload' },
  ],
  Python: [
    { text: 'cd into the project folder', command: 'cd {PATH}' },
    { text: 'Create pyproject.toml (bare or via Poetry)', command: 'touch pyproject.toml' },
    { text: 'Come back here and click Reload' },
  ],
  Empty: [
    { text: 'Populate the folder with your project files — whatever stack you use' },
    { text: 'Come back here and click Reload' },
  ],
};

// ─── Page ───────────────────────────────────────────────────────────

export default function SetupPage() {
  const router = useRouter();
  const { state: projectState, reload: reloadProject } = useProject();

  // shared state
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<InitProjectResult | null>(null);
  const [resultEngine, setResultEngine] = useState<EngineKey>('Empty');
  const [finalPath, setFinalPath] = useState<string>('');

  // modal state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerMode, setPickerMode] = useState<PickerMode>('connect');

  // ─── Connect tab state ────────────────────────────────────────
  const [connectPath, setConnectPath] = useState('');
  const [connectPasted, setConnectPasted] = useState('');
  const [connectingBusy, setConnectingBusy] = useState(false);
  // When "init-empty" intent fires, we switch to asking for engine:
  const [connectEmptyEngine, setConnectEmptyEngine] = useState<EngineKey | null>(null);

  // ─── Create tab state ─────────────────────────────────────────
  const [createParent, setCreateParent] = useState('');
  const [createName, setCreateName] = useState('');
  const [createEngine, setCreateEngine] = useState<EngineKey>('Godot');
  const [createDescription, setCreateDescription] = useState('');
  const [createConventions, setCreateConventions] = useState('');
  const [createBusy, setCreateBusy] = useState(false);

  // ─── Picker handlers ──────────────────────────────────────────

  const openPicker = useCallback((mode: PickerMode) => {
    setError(null);
    setPickerMode(mode);
    setPickerOpen(true);
  }, []);

  const handlePickerSelect = useCallback(
    async (absPath: string, intent: 'reconnect' | 'connect-init' | 'init-empty' | null) => {
      setPickerOpen(false);
      setError(null);

      if (pickerMode === 'create') {
        setCreateParent(absPath);
        return;
      }

      // Connect mode — three intents
      setConnectPath(absPath);
      if (intent === 'reconnect') {
        // Just reload. Requires PROJECT_REPO_LOCAL_PATH to already match;
        // surface guidance if reload doesn't load the project.
        setConnectingBusy(true);
        try {
          await reloadProject();
          // Check after reload
          setTimeout(() => {
            // ProjectState comes from SSE — read via api instead for certainty
            void api.getProject().then((s) => {
              if (s.loaded && s.source === absPath) {
                router.push('/');
              } else {
                setError(
                  `PROJECT_REPO_LOCAL_PATH is not set to this path. Edit .env → PROJECT_REPO_LOCAL_PATH=${absPath} → docker compose up -d server`
                );
              }
            });
          }, 200);
        } finally {
          setConnectingBusy(false);
        }
        return;
      }

      if (intent === 'connect-init') {
        // Auto-detect engine and init
        setConnectingBusy(true);
        try {
          const res = await api.initProject({ path: absPath });
          setResult(res);
          setResultEngine(engineFromDetected(res.detected.engine));
          setFinalPath(absPath);
        } catch (e) {
          setError(e instanceof Error ? e.message : 'Init failed');
        } finally {
          setConnectingBusy(false);
        }
        return;
      }

      if (intent === 'init-empty') {
        // Show engine picker inline (don't init yet)
        setConnectEmptyEngine('Godot');
        return;
      }
    },
    [pickerMode, reloadProject, router]
  );

  const handleConnectEmptyInit = useCallback(async () => {
    if (!connectEmptyEngine || !connectPath) return;
    const tpl = ENGINE_TEMPLATES[connectEmptyEngine];
    setConnectingBusy(true);
    setError(null);
    try {
      const req: InitProjectRequest = {
        path: connectPath,
        engine: tpl.engine,
        language: tpl.language,
        testRunner: tpl.testRunner,
      };
      const res = await api.initProject(req);
      setResult(res);
      setResultEngine(connectEmptyEngine);
      setFinalPath(connectPath);
      setConnectEmptyEngine(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Init failed');
    } finally {
      setConnectingBusy(false);
    }
  }, [connectEmptyEngine, connectPath]);

  // ─── Pasted path fallback (connect) ──────────────────────────

  const handlePastedConnect = useCallback(async () => {
    if (!connectPasted.trim()) return;
    setConnectingBusy(true);
    setError(null);
    try {
      await reloadProject();
      const s = await api.getProject();
      if (s.loaded) {
        router.push('/');
      } else {
        setError(
          `Could not load project. Make sure PROJECT_REPO_LOCAL_PATH=${connectPasted.trim()} is set and .ludus/project.yaml exists.`
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Connect failed');
    } finally {
      setConnectingBusy(false);
    }
  }, [connectPasted, reloadProject, router]);

  // ─── Create submit ────────────────────────────────────────────

  const handleCreate = useCallback(async () => {
    if (!createParent || !createName.trim()) return;
    const tpl = ENGINE_TEMPLATES[createEngine];
    setCreateBusy(true);
    setError(null);
    try {
      const mk = await api.mkdir({ parent: createParent, name: createName.trim() });
      const req: InitProjectRequest = {
        path: mk.path,
        engine: tpl.engine,
        language: tpl.language,
        testRunner: tpl.testRunner,
        description: createDescription.trim() || undefined,
        conventions: createConventions.trim() || undefined,
      };
      const res = await api.initProject(req);
      setResult(res);
      setResultEngine(createEngine);
      setFinalPath(mk.path);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Create failed');
    } finally {
      setCreateBusy(false);
    }
  }, [createParent, createName, createEngine, createDescription, createConventions]);

  // ─── Finish ───────────────────────────────────────────────────

  const handleFinish = useCallback(async () => {
    await reloadProject();
    const s = await api.getProject();
    if (s.loaded && s.source === finalPath) {
      router.push('/');
    } else {
      setError(
        `Project not loaded yet. Set PROJECT_REPO_LOCAL_PATH=${finalPath} in .env and run "docker compose up -d server", then click Reload again.`
      );
    }
  }, [reloadProject, router, finalPath]);

  // ─── Connected state (already loaded) ──────────────────────────

  if (projectState.loaded && projectState.config && !result) {
    return (
      <div className="pt-8 max-w-3xl mx-auto">
        <div className="text-kicker text-[var(--burgundy)] mb-2">
          <span>Connected</span>
          <span className="mx-2 text-[var(--rule-strong)]">·</span>
          <span className="text-[var(--muted-foreground)]">Project Ready</span>
        </div>
        <h1 className="text-display-2 text-[var(--ink)]">
          {projectState.config.name}
          <span className="italic text-[var(--burgundy)]">.</span>
        </h1>
        {projectState.config.description && (
          <p className="mt-4 text-lg text-[var(--ink-2)] leading-relaxed font-[var(--font-display)] italic">
            {projectState.config.description}
          </p>
        )}
        <div className="mt-6 pt-6 border-t border-[var(--rule)] space-y-4">
          {projectState.config.stack && (
            <div className="flex flex-wrap gap-2 items-center">
              <span className="text-kicker text-[var(--muted-foreground)]">Stack</span>
              {projectState.config.stack.engine && (
                <span className="inline-flex items-center rounded-full border border-[var(--rule-strong)] bg-[var(--surface)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--ink-2)]">
                  {projectState.config.stack.engine}
                  {projectState.config.stack.engine_version && ` ${projectState.config.stack.engine_version}`}
                </span>
              )}
              {projectState.config.stack.language && (
                <span className="inline-flex items-center rounded-full border border-[var(--rule-strong)] bg-[var(--surface)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--ink-2)]">
                  {projectState.config.stack.language}
                </span>
              )}
            </div>
          )}
          {projectState.source && (
            <div>
              <div className="text-kicker text-[var(--muted-foreground)] mb-1">Source</div>
              <div className="text-[11px] font-mono text-[var(--ink-2)] break-all">
                {projectState.source}
              </div>
            </div>
          )}
          <div className="pt-2">
            <Button variant="outline" size="sm" onClick={() => router.push('/')}>
              ← Back to Dashboard
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="pt-8 max-w-3xl mx-auto">
      {/* Header */}
      <header className="pb-6 border-b-2 border-[var(--ink)]">
        <div className="text-kicker text-[var(--burgundy)] mb-3">
          <span>Getting Started</span>
          <span className="mx-2 text-[var(--rule-strong)]">·</span>
          <span className="text-[var(--muted-foreground)]">Step 1 of 1</span>
        </div>
        <h1 className="text-display-2 text-[var(--ink)]">
          Point Ludus at a project
          <span className="italic text-[var(--burgundy)]">.</span>
        </h1>
        <p className="mt-4 text-base text-[var(--ink-2)] max-w-2xl leading-relaxed">
          <span className="dropcap" style={{ color: 'var(--burgundy)' }}>L</span>
          udus scaffolds a <code className="px-1 py-0.5 rounded-xs bg-[var(--surface)] text-[var(--oxblood)] font-mono text-sm">.ludus/</code> directory in your repo — engine auto-detected, room templates seeded, prd docs discovered. Pick a folder; it does the rest.
        </p>
      </header>

      {error && (
        <div
          className="mt-6 text-sm rounded-sm px-3 py-2"
          style={{
            color: 'var(--oxblood)',
            border: '1px solid color-mix(in oklch, var(--oxblood) 30%, transparent)',
            background: 'color-mix(in oklch, var(--oxblood) 8%, transparent)',
          }}
        >
          {error}
        </div>
      )}

      {/* Result screen takes over if init succeeded */}
      {result ? (
        <PostCreatePanel
          engine={resultEngine}
          finalPath={finalPath}
          detected={result.detected}
          yamlPath={result.yamlPath}
          onFinish={handleFinish}
        />
      ) : (
        <Tabs defaultValue="create" className="mt-6">
          <TabsList>
            <TabsTrigger value="create">
              <Wand2 className="size-3.5 mr-1.5" />
              Create New Project
            </TabsTrigger>
            <TabsTrigger value="connect">
              <LinkIcon className="size-3.5 mr-1.5" />
              Connect Existing Repo
            </TabsTrigger>
          </TabsList>

          {/* ── Create ────────────────────────────────────── */}
          <TabsContent value="create" className="mt-6 space-y-5">
            <div>
              <label className="text-kicker text-[var(--muted-foreground)]">
                1. Parent folder
              </label>
              <div className="mt-2 flex items-center gap-3">
                <div className="flex-1 rounded-xs border border-[var(--rule-strong)] bg-[var(--surface)] px-3 py-2 text-xs font-mono text-[var(--ink-2)] break-all min-h-[2.25rem] flex items-center">
                  {createParent || (
                    <span className="text-[var(--muted-foreground)]">
                      No folder selected — click Browse
                    </span>
                  )}
                </div>
                <Button variant="outline" size="sm" onClick={() => openPicker('create')}>
                  <FolderOpen className="size-3.5 mr-1.5" />
                  Browse…
                </Button>
              </div>
            </div>

            {createParent && (
              <>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-kicker text-[var(--muted-foreground)]">
                      2. Project name
                    </label>
                    <Input
                      value={createName}
                      onChange={(e) => setCreateName(e.target.value)}
                      placeholder="my-new-game"
                      className="mt-1.5 font-mono text-xs"
                    />
                    <p className="mt-1 text-[10px] text-[var(--muted-foreground)] font-mono">
                      Creates: {createParent}/{createName || '…'}
                    </p>
                  </div>
                  <div>
                    <label className="text-kicker text-[var(--muted-foreground)]">
                      3. Project type
                    </label>
                    <div className="mt-1.5">
                      <Select
                        value={createEngine}
                        onValueChange={(v) => setCreateEngine(v as EngineKey)}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(Object.keys(ENGINE_TEMPLATES) as EngineKey[]).map((k) => (
                            <SelectItem key={k} value={k}>
                              {ENGINE_TEMPLATES[k].label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="text-kicker text-[var(--muted-foreground)]">
                    Description (optional)
                  </label>
                  <Input
                    value={createDescription}
                    onChange={(e) => setCreateDescription(e.target.value)}
                    placeholder="What kind of project is this?"
                    className="mt-1.5 text-xs"
                  />
                </div>

                <div>
                  <label className="text-kicker text-[var(--muted-foreground)]">
                    Coding conventions (optional, injected into all agent prompts)
                  </label>
                  <textarea
                    value={createConventions}
                    onChange={(e) => setCreateConventions(e.target.value)}
                    rows={3}
                    placeholder="Use snake_case for variables. Signals use past tense..."
                    className="mt-1.5 w-full rounded-xs border border-[var(--rule-strong)] bg-[var(--surface)] px-3 py-2 text-xs font-mono focus:outline-none focus:border-[var(--burgundy)]"
                  />
                </div>

                <Button
                  onClick={handleCreate}
                  disabled={createBusy || !createName.trim()}
                >
                  {createBusy ? (
                    <>
                      <RefreshCw className="size-3.5 mr-1.5 animate-spin" />
                      Creating…
                    </>
                  ) : (
                    'Create & Initialize'
                  )}
                </Button>
              </>
            )}
          </TabsContent>

          {/* ── Connect ───────────────────────────────────── */}
          <TabsContent value="connect" className="mt-6 space-y-5">
            <p className="text-sm text-[var(--ink-2)] leading-relaxed">
              Connect to an existing repo. Ludus detects the engine and scaffolds <code className="px-1 rounded-xs bg-[var(--surface)] text-[var(--oxblood)] font-mono text-xs">.ludus/</code> if missing.
            </p>

            <div>
              <label className="text-kicker text-[var(--muted-foreground)]">
                Project folder
              </label>
              <div className="mt-2 flex items-center gap-3">
                <div className="flex-1 rounded-xs border border-[var(--rule-strong)] bg-[var(--surface)] px-3 py-2 text-xs font-mono text-[var(--ink-2)] break-all min-h-[2.25rem] flex items-center">
                  {connectPath || (
                    <span className="text-[var(--muted-foreground)]">
                      No folder selected — click Browse
                    </span>
                  )}
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => openPicker('connect')}
                  disabled={connectingBusy}
                >
                  <FolderOpen className="size-3.5 mr-1.5" />
                  Browse…
                </Button>
              </div>
            </div>

            {/* Empty folder — engine picker prompt */}
            {connectEmptyEngine !== null && (
              <div
                className="rounded-sm p-4 space-y-3"
                style={{
                  border: '1px solid color-mix(in oklch, var(--burgundy) 30%, transparent)',
                  background: 'color-mix(in oklch, var(--burgundy) 6%, transparent)',
                }}
              >
                <div className="text-xs text-[var(--ink-2)]">
                  This folder is empty. Pick a project type to initialize with:
                </div>
                <div className="flex items-center gap-2">
                  <Select
                    value={connectEmptyEngine}
                    onValueChange={(v) => setConnectEmptyEngine(v as EngineKey)}
                  >
                    <SelectTrigger className="max-w-[220px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(ENGINE_TEMPLATES) as EngineKey[]).map((k) => (
                        <SelectItem key={k} value={k}>
                          {ENGINE_TEMPLATES[k].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    size="sm"
                    onClick={handleConnectEmptyInit}
                    disabled={connectingBusy}
                  >
                    {connectingBusy ? 'Initializing…' : 'Initialize'}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setConnectEmptyEngine(null)}
                    disabled={connectingBusy}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}

            {/* Advanced fallback */}
            <details className="text-xs">
              <summary className="cursor-pointer text-[var(--muted-foreground)] hover:text-[var(--ink-2)]">
                Advanced: paste absolute path
              </summary>
              <div className="mt-3 space-y-2">
                <div className="flex gap-2">
                  <Input
                    value={connectPasted}
                    onChange={(e) => setConnectPasted(e.target.value)}
                    placeholder="/path/to/existing-repo"
                    className="font-mono text-xs flex-1"
                  />
                  <Button
                    size="sm"
                    onClick={handlePastedConnect}
                    disabled={connectingBusy || !connectPasted.trim()}
                  >
                    {connectingBusy ? 'Loading…' : 'Connect'}
                  </Button>
                </div>
                <p className="text-[var(--muted-foreground)] leading-relaxed">
                  You must set <code className="px-1 rounded-xs bg-[var(--surface)] text-[var(--oxblood)] font-mono">PROJECT_REPO_LOCAL_PATH</code> in <code className="px-1 rounded-xs bg-[var(--surface)] text-[var(--oxblood)] font-mono">.env</code> to the path above and restart the server for the mount to take effect.
                </p>
              </div>
            </details>
          </TabsContent>
        </Tabs>
      )}

      <FolderPickerModal
        open={pickerOpen}
        mode={pickerMode}
        onClose={() => setPickerOpen(false)}
        onSelect={handlePickerSelect}
      />
    </div>
  );
}

// ─── PostCreatePanel ────────────────────────────────────────────────

function PostCreatePanel({
  engine,
  finalPath,
  detected,
  yamlPath,
  onFinish,
}: {
  engine: EngineKey;
  finalPath: string;
  detected: InitProjectResult['detected'];
  yamlPath: string;
  onFinish: () => void;
}) {
  const steps = useMemo(() => NEXT_STEPS[engine], [engine]);
  const envLineCmd = `PROJECT_REPO_LOCAL_PATH=${finalPath}`;

  return (
    <div
      className="mt-6 rounded-sm p-6 space-y-5"
      style={{
        border: '1px solid color-mix(in oklch, var(--forest) 30%, transparent)',
        background: 'color-mix(in oklch, var(--forest) 6%, transparent)',
      }}
    >
      <div>
        <div className="text-kicker mb-2" style={{ color: 'var(--forest)' }}>
          .ludus/ initialized
        </div>
        <h2 className="text-xl font-[var(--font-display)] text-[var(--ink)]">
          Next steps — {ENGINE_TEMPLATES[engine].label}
          <span className="italic text-[var(--burgundy)]">.</span>
        </h2>
      </div>

      <div className="grid grid-cols-2 gap-3 text-xs">
        <div>
          <span className="text-[var(--muted-foreground)]">Engine: </span>
          <span className="text-[var(--ink)] font-medium">{detected.engine}</span>
          {detected.engine_version && (
            <span className="text-[var(--ink-2)]"> {detected.engine_version}</span>
          )}
        </div>
        <div>
          <span className="text-[var(--muted-foreground)]">Language: </span>
          <span className="text-[var(--ink)] font-medium">{detected.language}</span>
        </div>
      </div>

      {/* Path + copy */}
      <div className="space-y-1.5">
        <div className="text-kicker text-[var(--muted-foreground)]">Project path</div>
        <div className="flex items-stretch gap-2">
          <code className="flex-1 rounded-xs border border-[var(--rule)] bg-[var(--paper)] px-3 py-2 text-xs font-mono text-[var(--ink)] break-all">
            {finalPath}
          </code>
          <CopyButton text={finalPath} label="Copy path" />
        </div>
      </div>

      {/* Steps */}
      <ol className="space-y-3">
        {steps.map((step, i) => (
          <li key={i} className="flex gap-3">
            <span
              className="shrink-0 inline-flex items-center justify-center size-5 rounded-full text-[10px] font-mono tabular-nums"
              style={{
                background: 'var(--forest)',
                color: 'var(--paper)',
              }}
            >
              {i + 1}
            </span>
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="text-xs text-[var(--ink-2)] leading-relaxed">{step.text}</div>
              {step.command && (
                <div className="flex items-stretch gap-2">
                  <code className="flex-1 rounded-xs border border-[var(--rule)] bg-[var(--paper)] px-2 py-1.5 text-[11px] font-mono text-[var(--oxblood)] break-all">
                    {step.command.replace('{PATH}', finalPath)}
                  </code>
                  <CopyButton text={step.command.replace('{PATH}', finalPath)} label="Copy" />
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>

      {/* Env line */}
      <div className="pt-4 border-t border-[var(--rule)] space-y-2">
        <div className="text-kicker text-[var(--muted-foreground)]">
          Final: set env var + restart server
        </div>
        <p className="text-xs text-[var(--ink-2)] leading-relaxed">
          Add this to <code className="px-1 rounded-xs bg-[var(--paper)] border border-[var(--rule)] text-[var(--oxblood)] font-mono">.env</code> then <code className="px-1 rounded-xs bg-[var(--paper)] border border-[var(--rule)] text-[var(--oxblood)] font-mono">docker compose up -d server</code>:
        </p>
        <div className="flex items-stretch gap-2">
          <code className="flex-1 rounded-xs border border-[var(--rule)] bg-[var(--paper)] px-2 py-1.5 text-[11px] font-mono text-[var(--oxblood)] break-all">
            {envLineCmd}
          </code>
          <CopyButton text={envLineCmd} label="Copy env line" />
        </div>
        <div className="text-[10px] font-mono text-[var(--muted-foreground)] break-all pt-1">
          YAML at: {yamlPath}
        </div>
      </div>

      <div className="flex items-center gap-2 pt-2">
        <Button size="sm" onClick={onFinish}>
          <ExternalLink className="size-3.5 mr-1.5" />
          Reload &amp; Go to Dashboard
        </Button>
        <span className="text-[10px] text-[var(--muted-foreground)]">
          (requires the env + restart above to take effect)
        </span>
      </div>
    </div>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  }, [text]);

  return (
    <button
      onClick={handleCopy}
      className="shrink-0 inline-flex items-center gap-1.5 rounded-xs border border-[var(--rule-strong)] bg-[var(--paper)] px-2 py-1.5 text-[10px] font-mono text-[var(--ink-2)] hover:text-[var(--burgundy)] hover:border-[var(--burgundy)] transition-colors"
      title={label}
    >
      {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
      <span>{copied ? 'Copied' : label}</span>
    </button>
  );
}

// ─── Helpers ────────────────────────────────────────────────────────

function engineFromDetected(engine: string): EngineKey {
  const map: Record<string, EngineKey> = {
    Godot: 'Godot',
    Rust: 'Rust',
    Node: 'Node',
    Go: 'Go',
    Python: 'Python',
  };
  return map[engine] ?? 'Empty';
}
