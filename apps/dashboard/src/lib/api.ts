const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export const api = {
  // Health
  health: () =>
    request<{ status: string; checks: Record<string, string>; uptime: number }>('/health'),

  // Cycles
  listCycles: () => request<unknown[]>('/cycles'),
  getCycle: (id: number) => request<unknown>(`/cycles/${id}`),
  createCycle: (goal: string) =>
    request<unknown>('/cycles', { method: 'POST', body: JSON.stringify({ goal }) }),
  updateCycle: (id: number, data: Record<string, unknown>) =>
    request<unknown>(`/cycles/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),

  // Tasks
  listTasks: (params?: { cycleId?: number; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.cycleId) qs.set('cycleId', String(params.cycleId));
    if (params?.status) qs.set('status', params.status);
    return request<unknown[]>(`/tasks?${qs}`);
  },
  getTask: (id: string) => request<unknown>(`/tasks/${id}`),
  updateTask: (id: string, data: Record<string, unknown>) =>
    request<unknown>(`/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  retryTask: (id: string) => request<unknown>(`/tasks/${id}/retry`, { method: 'POST' }),

  // Agent Runs
  listAgentRuns: (params?: {
    cycleId?: number;
    taskId?: string;
    status?: string;
    role?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.cycleId) qs.set('cycleId', String(params.cycleId));
    if (params?.taskId) qs.set('taskId', params.taskId);
    if (params?.status) qs.set('status', params.status);
    if (params?.role) qs.set('role', params.role);
    return request<unknown[]>(`/agents?${qs}`);
  },
  getAgentRun: (id: string) => request<unknown>(`/agents/${id}`),
  getAgentEvents: (id: string, type?: string) => {
    const qs = type ? `?type=${type}` : '';
    return request<unknown[]>(`/agents/${id}/events${qs}`);
  },

  // Jobs
  listJobs: (params?: { status?: string; type?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.type) qs.set('type', params.type);
    return request<unknown[]>(`/jobs?${qs}`);
  },
  approveJob: (id: string) => request<unknown>(`/jobs/${id}/approve`, { method: 'POST' }),
  rejectJob: (id: string, reason?: string) =>
    request<unknown>(`/jobs/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),

  // Knowledge
  listKnowledge: (params?: { category?: string; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.category) qs.set('category', params.category);
    if (params?.status) qs.set('status', params.status);
    return request<unknown[]>(`/knowledge?${qs}`);
  },
  createKnowledge: (data: { title: string; category: string; content: string }) =>
    request<unknown>('/knowledge', { method: 'POST', body: JSON.stringify(data) }),
  patchKnowledge: (id: string, data: Record<string, unknown>) =>
    request<unknown>(`/knowledge/by-id?id=${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  // Control
  getControl: () => request<unknown>('/control'),
  updateControl: (data: Record<string, unknown>) =>
    request<unknown>('/control', { method: 'PATCH', body: JSON.stringify(data) }),

  // Rooms
  listRooms: (params?: { parent?: string; lifecycle?: string; type?: string }) => {
    const qs = new URLSearchParams();
    if (params?.parent) qs.set('parent', params.parent);
    if (params?.lifecycle) qs.set('lifecycle', params.lifecycle);
    if (params?.type) qs.set('type', params.type);
    return request<RoomTreeNode[]>(`/rooms?${qs}`);
  },
  getRoomTree: () => request<RoomTreeNode[]>('/rooms/tree'),
  getRoom: (id: string) => request<unknown>(`/rooms/${id}`),

  // Specs
  listSpecs: (params?: { roomId?: string; type?: string; state?: string; tags?: string }) => {
    const qs = new URLSearchParams();
    if (params?.roomId) qs.set('roomId', params.roomId);
    if (params?.type) qs.set('type', params.type);
    if (params?.state) qs.set('state', params.state);
    if (params?.tags) qs.set('tags', params.tags);
    return request<SpecItem[]>(`/specs?${qs}`);
  },
  createSpec: (data: Record<string, unknown>) =>
    request<SpecItem>('/specs', { method: 'POST', body: JSON.stringify(data) }),
  updateSpec: (id: string, data: Record<string, unknown>) =>
    request<SpecItem>(`/specs/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  archiveStaleSpecs: (roomId: string) =>
    request<{ archived: number }>('/specs/archive-stale', {
      method: 'POST',
      body: JSON.stringify({ roomId }),
    }),

  // Tests
  listTests: (params?: { taskId?: string; cycleId?: number; layer?: string; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.taskId) qs.set('taskId', params.taskId);
    if (params?.cycleId) qs.set('cycleId', String(params.cycleId));
    if (params?.layer) qs.set('layer', params.layer);
    if (params?.status) qs.set('status', params.status);
    return request<TestResultItem[]>(`/tests?${qs}`);
  },

  // Jobs (answer)
  answerJob: (id: string, answers: Record<string, string>, feedback?: string) =>
    request<unknown>(`/jobs/${id}/answer`, {
      method: 'POST',
      body: JSON.stringify({ answers, feedback }),
    }),

  // Milestones
  listMilestones: (params?: { status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    return request<MilestoneItem[]>(`/milestones?${qs}`);
  },
  getMilestone: (id: string) =>
    request<MilestoneDetail>(`/milestones/${encodeURIComponent(id)}`),
  createMilestone: (data: {
    id: string;
    name: string;
    description?: string;
    goals?: string[];
    features?: string[];
    dependsOn?: string[];
    estimatedWeeks?: number;
    source?: 'human' | 'orchestrator';
    prdRef?: string;
  }) => request<MilestoneItem>('/milestones', { method: 'POST', body: JSON.stringify(data) }),
  updateMilestone: (id: string, data: Record<string, unknown>) =>
    request<MilestoneItem>(`/milestones/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  reorderMilestones: (items: Array<{ id: string; order: number }>) =>
    request<{ reordered: number }>('/milestones/reorder', {
      method: 'PATCH',
      body: JSON.stringify(items),
    }),
  confirmMilestone: (id: string) =>
    request<MilestoneItem>(`/milestones/${encodeURIComponent(id)}/confirm`, { method: 'POST' }),
  archiveMilestone: (id: string) =>
    request<MilestoneItem>(`/milestones/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Assets
  listAssets: (params?: { category?: string; milestone?: string; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.category) qs.set('category', params.category);
    if (params?.milestone) qs.set('milestone', params.milestone);
    if (params?.status) qs.set('status', params.status);
    return request<AssetSpec[]>(`/assets?${qs}`);
  },
  getAssetMetadata: (assetId: string) =>
    request<AssetMetadata>(`/assets/${encodeURIComponent(assetId)}/metadata`),

  // Inbox
  listInbox: (params?: { type?: string; cycleId?: number }) => {
    const qs = new URLSearchParams();
    if (params?.type) qs.set('type', params.type);
    if (params?.cycleId) qs.set('cycleId', String(params.cycleId));
    return request<InboxItem[]>(`/inbox?${qs}`);
  },
  getInboxCount: () => request<{ count: number }>('/inbox/count'),
  getInboxItem: (id: string) => request<InboxItem>(`/inbox/${encodeURIComponent(id)}`),
  resolveInbox: (id: string, body: InboxResolveBody) =>
    request<{ status: string; id: string }>(`/inbox/${encodeURIComponent(id)}/resolve`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // Project config
  getProject: () => request<ProjectState>('/project'),
  reloadProject: () => request<ProjectState>('/project/reload', { method: 'POST' }),
  initProject: (data: InitProjectRequest) =>
    request<InitProjectResult>('/project/init', { method: 'POST', body: JSON.stringify(data) }),

  // Filesystem browser
  browseFs: (path?: string, showHidden?: boolean) => {
    const qs = new URLSearchParams();
    if (path) qs.set('path', path);
    if (showHidden) qs.set('showHidden', 'true');
    return request<BrowseFsResult>(`/fs/browse?${qs}`);
  },
  mkdir: (data: { parent: string; name: string }) =>
    request<{ path: string }>('/fs/mkdir', { method: 'POST', body: JSON.stringify(data) }),
};

// ─── Project types ──────────────────────────────────────────────────

export interface ProjectConfigBody {
  id: string;
  name: string;
  description?: string;
  stack?: {
    engine?: string;
    engine_version?: string;
    language?: string;
    test_runner?: string;
    os?: string;
  };
  paths?: Record<string, string | undefined>;
  constants?: Record<string, string | number>;
  test_layers?: Array<{ id: string; name: string; runner?: string }>;
}

export interface ProjectState {
  loaded: boolean;
  config: ProjectConfigBody | null;
  source: string | null;
  error: string | null;
  loadedAt: string | null;
}

export interface InitProjectRequest {
  path: string;
  name?: string;
  description?: string;
  conventions?: string;
  engine?: string;
  engineVersion?: string;
  language?: string;
  testRunner?: string;
}

export interface InitProjectResult {
  scaffolded: boolean;
  projectId: string;
  detected: {
    engine: string;
    language: string;
    test_runner?: string;
    engine_version?: string;
  };
  prdDocsFound: number;
  yamlPath: string;
  yaml: string;
}

// ─── Filesystem browser types ──────────────────────────────────────

export type EngineMarker = 'godot' | 'rust' | 'node' | 'go' | 'python';

export interface BrowseFsEntry {
  name: string;
  isDirectory: boolean;
  hasLudus: boolean;
  hasMarker: EngineMarker | null;
  writable: boolean;
}

export interface BrowseFsResult {
  path: string;
  parent: string | null;
  entries: BrowseFsEntry[];
  truncated: boolean;
  totalCount: number;
  self: {
    hasLudus: boolean;
    hasMarker: EngineMarker | null;
    writable: boolean;
    isEmpty: boolean;
  };
  browseRoot: string;
  projectsRoot: string;
}

// ─── Milestone types ────────────────────────────────────────────────

export interface MilestoneItem {
  _id: string;
  name: string;
  description?: string;
  goals: string[];
  features: string[];
  dependsOn: string[];
  estimatedWeeks: number;
  status: 'proposed' | 'planned' | 'active' | 'completed' | 'blocked' | 'archived';
  source?: 'human' | 'orchestrator';
  prdRef?: string;
  cycles: number[];
  startedAt?: string;
  completedAt?: string;
  totalCostUsd: number;
  order: number;
  createdAt?: string;
}

export interface MilestoneCycleDetail {
  _id: number;
  goal: string;
  phase: string;
  status: string;
  metrics?: { totalCostUsd?: number; tasksCompleted?: number; tasksFailed?: number };
}

export interface MilestoneDetail extends MilestoneItem {
  cyclesDetail: MilestoneCycleDetail[];
  specs: Array<{ _id: string; title: string; type: string; state: string }>;
}

// ─── Asset types ────────────────────────────────────────────────────

export type AssetStatus = 'planned' | 'placeholder' | 'replaced' | 'final';

export interface AssetFileMeta {
  relPath: string;
  sizeBytes: number;
  sha256?: string;
  width?: number;
  height?: number;
  hframes?: number;
  duration?: number;
  modifiedAt?: string;
}

export interface AssetSpec {
  assetId: string;
  category: string;
  subcategory?: string;
  name: string;
  type: 'texture' | 'audio' | 'spriteframes' | 'font' | 'theme' | 'shader' | 'particles' | 'unknown';
  spec?: string;
  milestone?: string;
  priority?: 'high' | 'medium' | 'low';
  status: AssetStatus;
  file?: AssetFileMeta;
}

export interface AssetMetadata {
  assetId: string;
  file?: AssetFileMeta;
  history: Array<{ commit: string; date: string; message: string }>;
  usedIn: string[];
}

// ─── Inbox types ────────────────────────────────────────────────────

export type InboxItemType =
  | 'approval'
  | 'plan_qa'
  | 'plan_review'
  | 'pr_gate'
  | 'draft_spec'
  | 'next_cycle';

export interface InboxItem {
  id: string;
  type: InboxItemType;
  source: {
    kind: 'job' | 'spec' | 'task';
    refId: string;
    cycleId?: number;
    taskId?: string;
    agentRunId?: string;
  };
  title: string;
  preview: string;
  urgency: 'low' | 'normal' | 'urgent';
  status: 'unread' | 'read';
  payload: Record<string, unknown>;
  createdAt: string;
  readAt?: string;
}

export interface InboxResolveBody {
  action: 'approve' | 'reject' | 'answer' | 'activate_spec' | 'archive_spec';
  reason?: string;
  answers?: Record<string, string>;
  feedback?: string;
}

// ─── Room & Spec types ──────────────────────────────────────────────

export interface RoomTreeNode {
  _id: string;
  name: string;
  type: string;
  owner: string;
  lifecycle: string;
  path: string;
  specCount: { total: number; draft: number };
  children: RoomTreeNode[];
}

export interface SpecItem {
  _id: string;
  roomId: string;
  type: string;
  state: string;
  title: string;
  summary: string;
  detail: string;
  provenance: {
    source_type: string;
    confidence: number;
    source_ref?: string;
    cycle_tag?: string;
  };
  qualityScore: number;
  lastReferencedAt?: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface TestResultItem {
  _id: string;
  taskId: string;
  cycleId: number;
  agentRunId: string;
  layer: string;
  status: string;
  totalTests: number;
  passed: number;
  failed: number;
  durationMs: number;
  failures: Array<{
    testName: string;
    assertion: string;
    expected?: string;
    actual?: string;
    file?: string;
    line?: number;
  }>;
  createdAt: string;
}

// ─── Analytics types ────────────────────────────────────────────────

export interface SpendingByCycle {
  cycleId: number;
  totalCostUsd: number;
  runCount: number;
}

export interface SpendingByRole {
  role: string;
  totalCostUsd: number;
  runCount: number;
}

export interface SpendingAnalytics {
  byCycle: SpendingByCycle[];
  byRole: SpendingByRole[];
}

export function getSpendingAnalytics(): Promise<SpendingAnalytics> {
  return request<SpendingAnalytics>('/analytics/spending');
}

export interface TaskByType {
  type: string;
  total: number;
  done: number;
  failed: number;
  avgRetryCount: number;
}

export interface TaskByCycle {
  cycleId: number;
  total: number;
  done: number;
  failed: number;
  avgRetryCount: number;
}

export interface TaskAnalytics {
  byType: TaskByType[];
  byCycle: TaskByCycle[];
}

export function getTaskAnalytics(): Promise<TaskAnalytics> {
  return request<TaskAnalytics>('/analytics/tasks');
}
