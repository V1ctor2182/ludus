import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

// Hoisted config box — tests mutate browseRoot/projectsRoot per-case; the
// mock factory returns getters that re-read the box every access.
const { box } = vi.hoisted(() => ({
  box: { browseRoot: '', projectsRoot: '' },
}));

vi.mock('../../src/config.js', () => ({
  config: {
    get browseRoot() {
      return box.browseRoot;
    },
    get projectsRoot() {
      return box.projectsRoot;
    },
    // Fields touched during app.ts import chain (logger, pino-http etc.).
    nodeEnv: 'test',
    logLevel: 'silent',
    port: 3001,
    mongodbUri: 'mongodb://localhost:27017/test',
    sseHeartbeatIntervalMs: 30_000,
    projectRepoLocalPath: '',
  },
}));

// Mock mongoose like health.test.ts does so app.ts can import without
// requiring a real MongoDB connection. Start disconnected (readyState=0)
// so model compilation doesn't eagerly hit connection.db.collection().
const { readyStateBox } = vi.hoisted(() => ({
  readyStateBox: { value: 0 as number },
}));

vi.mock('mongoose', async (importOriginal) => {
  const actual = await importOriginal<typeof import('mongoose')>();
  const connectionProxy = new Proxy(actual.default.connection, {
    get(target, prop) {
      if (prop === 'readyState') return readyStateBox.value;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (target as any)[prop];
    },
  });
  const mongooseProxy = new Proxy(actual.default, {
    get(target, prop) {
      if (prop === 'connection') return connectionProxy;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (target as any)[prop];
    },
  });
  return { ...actual, default: mongooseProxy };
});

import { app } from '../../src/app.js';

let scratchRoot: string;

beforeEach(async () => {
  scratchRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ludus-fs-test-'));
  box.browseRoot = await fs.mkdtemp(path.join(scratchRoot, 'browse-'));
  box.projectsRoot = await fs.mkdtemp(path.join(scratchRoot, 'projects-'));
});

afterEach(async () => {
  await fs.rm(scratchRoot, { recursive: true, force: true });
});

// ─── /api/fs/browse ─────────────────────────────────────────────

describe('GET /api/fs/browse', () => {
  it('returns dirs and filters out files', async () => {
    await fs.mkdir(path.join(box.browseRoot, 'dirA'));
    await fs.mkdir(path.join(box.browseRoot, 'dirB'));
    await fs.writeFile(path.join(box.browseRoot, 'file.txt'), 'x');

    const res = await request(app).get('/api/fs/browse');

    expect(res.status).toBe(200);
    expect(res.body.entries.map((e: { name: string }) => e.name).sort()).toEqual(['dirA', 'dirB']);
    expect(res.body.path).toBe(await fs.realpath(box.browseRoot));
  });

  it('rejects paths outside browseRoot (400)', async () => {
    const res = await request(app).get('/api/fs/browse').query({ path: '/etc' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/sandbox/i);
  });

  it('rejects symlink pointing outside browseRoot (400)', async () => {
    const trick = path.join(box.browseRoot, 'trick');
    await fs.symlink('/etc', trick);

    const res = await request(app).get('/api/fs/browse').query({ path: trick });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/sandbox/i);
  });

  it('rejects ".." segments in input path (400)', async () => {
    const res = await request(app)
      .get('/api/fs/browse')
      .query({ path: `${box.browseRoot}/../etc` });
    expect(res.status).toBe(400);
  });

  it('works when browseRoot is itself a symlink', async () => {
    // Make browseRoot point at a different real dir via symlink.
    const realDir = await fs.mkdtemp(path.join(scratchRoot, 'real-'));
    await fs.mkdir(path.join(realDir, 'inner'));
    const linked = path.join(scratchRoot, 'linked-root');
    await fs.symlink(realDir, linked);
    box.browseRoot = linked;

    const res = await request(app).get('/api/fs/browse');
    expect(res.status).toBe(200);
    expect(res.body.entries.map((e: { name: string }) => e.name)).toContain('inner');
  });

  it('caps entries at 500 and sets truncated flag', async () => {
    // Create 505 dirs
    await Promise.all(
      Array.from({ length: 505 }, (_, i) =>
        fs.mkdir(path.join(box.browseRoot, `d${i.toString().padStart(4, '0')}`))
      )
    );

    const res = await request(app).get('/api/fs/browse');

    expect(res.status).toBe(200);
    expect(res.body.entries).toHaveLength(500);
    expect(res.body.truncated).toBe(true);
    expect(res.body.totalCount).toBe(505);
  });

  it('hides dotfiles by default, shows them with showHidden=true', async () => {
    await fs.mkdir(path.join(box.browseRoot, 'visible'));
    await fs.mkdir(path.join(box.browseRoot, '.hidden'));

    const hiddenOff = await request(app).get('/api/fs/browse');
    expect(hiddenOff.body.entries.map((e: { name: string }) => e.name)).toEqual(['visible']);

    const hiddenOn = await request(app).get('/api/fs/browse').query({ showHidden: 'true' });
    expect(hiddenOn.body.entries.map((e: { name: string }) => e.name).sort()).toEqual([
      '.hidden',
      'visible',
    ]);
  });

  it('annotates entries with hasLudus, hasMarker, writable', async () => {
    const godotRepo = path.join(box.browseRoot, 'godot-game');
    await fs.mkdir(godotRepo);
    await fs.writeFile(path.join(godotRepo, 'project.godot'), '[application]\n');

    const existingLudus = path.join(box.browseRoot, 'already-connected');
    await fs.mkdir(path.join(existingLudus, '.ludus'), { recursive: true });
    await fs.writeFile(path.join(existingLudus, '.ludus', 'project.yaml'), 'project: {}');

    const plain = path.join(box.browseRoot, 'plain-folder');
    await fs.mkdir(plain);

    const res = await request(app).get('/api/fs/browse');
    const byName: Record<string, { hasLudus: boolean; hasMarker: string | null; writable: boolean }> =
      Object.fromEntries(
        res.body.entries.map((e: { name: string; hasLudus: boolean; hasMarker: string | null; writable: boolean }) => [e.name, e])
      );

    expect(byName['godot-game'].hasMarker).toBe('godot');
    expect(byName['godot-game'].hasLudus).toBe(false);
    expect(byName['already-connected'].hasLudus).toBe(true);
    expect(byName['plain-folder'].hasMarker).toBeNull();
    // browseRoot is not inside projectsRoot, so writable=false
    expect(byName['godot-game'].writable).toBe(false);
  });
});

// ─── /api/fs/mkdir ─────────────────────────────────────────────

describe('POST /api/fs/mkdir', () => {
  it('creates a new folder inside projectsRoot', async () => {
    const res = await request(app)
      .post('/api/fs/mkdir')
      .send({ parent: box.projectsRoot, name: 'my-game' });

    expect(res.status).toBe(201);
    const created = res.body.path;
    const stat = await fs.stat(created);
    expect(stat.isDirectory()).toBe(true);
  });

  it.each([
    ['../x', 'dotdot escape'],
    ['a/b', 'slash'],
    ['.hidden', 'leading dot'],
    ['', 'empty'],
    ['trailing.', 'trailing dot'],
    ['trailing ', 'trailing space'],
    [' leading', 'leading space'],
    ['has space in middle', 'embedded space'],
  ])('rejects invalid name %p (%s)', async (name) => {
    const res = await request(app)
      .post('/api/fs/mkdir')
      .send({ parent: box.projectsRoot, name });
    expect(res.status).toBe(400);
  });

  it('accepts names with dots and hyphens in the middle', async () => {
    const res = await request(app)
      .post('/api/fs/mkdir')
      .send({ parent: box.projectsRoot, name: 'my-game_v1.2' });
    expect(res.status).toBe(201);
  });

  it('returns 409 if the folder already exists', async () => {
    await fs.mkdir(path.join(box.projectsRoot, 'duplicate'));

    const res = await request(app)
      .post('/api/fs/mkdir')
      .send({ parent: box.projectsRoot, name: 'duplicate' });

    expect(res.status).toBe(409);
  });

  it('rejects parent outside projectsRoot (inside browseRoot)', async () => {
    // browseRoot is separate from projectsRoot — parent inside browse
    // should not be writable.
    const res = await request(app)
      .post('/api/fs/mkdir')
      .send({ parent: box.browseRoot, name: 'nope' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/sandbox/i);
  });

  it('rejects parent that is a symlink pointing outside projectsRoot', async () => {
    // Create a symlink inside browseRoot pointing to projectsRoot-adjacent /tmp
    const escapeTarget = await fs.mkdtemp(path.join(os.tmpdir(), 'ludus-escape-'));
    const trickParent = path.join(box.browseRoot, 'trick-parent');
    await fs.symlink(escapeTarget, trickParent);

    const res = await request(app)
      .post('/api/fs/mkdir')
      .send({ parent: trickParent, name: 'nope' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/sandbox/i);

    await fs.rm(escapeTarget, { recursive: true, force: true });
  });

  it('works when parent IS a symlink but points inside projectsRoot', async () => {
    // symlink to a real dir inside projectsRoot should be allowed
    const real = path.join(box.projectsRoot, 'real-inside');
    await fs.mkdir(real);
    const linked = path.join(box.projectsRoot, 'linked-inside');
    await fs.symlink(real, linked);

    const res = await request(app)
      .post('/api/fs/mkdir')
      .send({ parent: linked, name: 'child' });

    expect(res.status).toBe(201);
    const stat = await fs.stat(path.join(real, 'child'));
    expect(stat.isDirectory()).toBe(true);
  });
});
