// Filesystem browser endpoints for the Setup Wizard folder picker.
//
// Assumes localhost-only dashboard traffic; no rate limiting. If exposed
// beyond loopback, add one.
//
// Two sandboxes (see config.ts):
//   config.browseRoot   — read-only listing boundary
//   config.projectsRoot — read-write boundary for mkdir + project init
//
// assertInSandbox() is the primary gate: realpath both the input and the
// sandbox root, then check startsWith. '..' rejection pre-resolve is
// belt-and-suspenders only — symlink trickery is caught by realpath.

import { Router } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { config } from '../config.js';
import { asyncHandler } from '../lib/async-handler.js';
import { ValidationError, ConflictError } from '../lib/errors.js';
import { PROJECT_CONFIG_DIR } from '@ludus/shared';

const router = Router();

const MAX_ENTRIES = 500;

// Marker files that identify a known engine/language stack. Mirrors
// ENGINE_MARKERS in routes/project.ts but returns a short tag, not full
// detection metadata.
const MARKER_TAGS: Array<{ file: string; tag: 'godot' | 'rust' | 'node' | 'go' | 'python' }> = [
  { file: 'project.godot', tag: 'godot' },
  { file: 'Cargo.toml', tag: 'rust' },
  { file: 'go.mod', tag: 'go' },
  { file: 'package.json', tag: 'node' },
  { file: 'pyproject.toml', tag: 'python' },
];

async function assertInSandbox(p: string, root: string): Promise<string> {
  if (p.split(path.sep).includes('..')) {
    throw new ValidationError('Path contains ".." segment');
  }
  const canonRoot = await fs.realpath(root).catch(() => {
    throw new ValidationError(`Sandbox root does not exist: ${root}`);
  });
  const resolved = path.resolve(p);
  const canon = await fs.realpath(resolved).catch(() => {
    throw new ValidationError(`Path does not exist: ${p}`);
  });
  if (canon !== canonRoot && !canon.startsWith(canonRoot + path.sep)) {
    throw new ValidationError('Path outside sandbox');
  }
  return canon;
}

async function detectEntryFlags(absPath: string): Promise<{
  hasLudus: boolean;
  hasMarker: 'godot' | 'rust' | 'node' | 'go' | 'python' | null;
}> {
  const [hasLudus, markerResults] = await Promise.all([
    fs
      .stat(path.join(absPath, PROJECT_CONFIG_DIR, 'project.yaml'))
      .then((s) => s.isFile())
      .catch(() => false),
    Promise.all(
      MARKER_TAGS.map(async (m) => {
        try {
          const s = await fs.stat(path.join(absPath, m.file));
          return s.isFile() ? m.tag : null;
        } catch {
          return null;
        }
      })
    ),
  ]);
  const hasMarker = markerResults.find((t) => t !== null) ?? null;
  return { hasLudus, hasMarker };
}

function isWritable(absPath: string, projectsRootCanon: string): boolean {
  return absPath === projectsRootCanon || absPath.startsWith(projectsRootCanon + path.sep);
}

// ─── GET /api/fs/browse ─────────────────────────────────────────────

const browseQuerySchema = z.object({
  path: z.string().optional(),
  showHidden: z
    .union([z.literal('true'), z.literal('false'), z.literal('1'), z.literal('0')])
    .optional(),
});

router.get(
  '/browse',
  asyncHandler(async (req, res) => {
    const parsed = browseQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw new ValidationError('Invalid query');
    }
    const showHidden =
      parsed.data.showHidden === 'true' || parsed.data.showHidden === '1';
    const requestedPath = parsed.data.path ?? config.browseRoot;

    const canon = await assertInSandbox(requestedPath, config.browseRoot);
    const projectsRootCanon = await fs.realpath(config.projectsRoot).catch(() => '');

    const dirents = await fs.readdir(canon, { withFileTypes: true });
    const dirs = dirents
      .filter((d) => d.isDirectory())
      .filter((d) => showHidden || !d.name.startsWith('.'))
      .sort((a, b) => a.name.localeCompare(b.name));

    const truncated = dirs.length > MAX_ENTRIES;
    const limited = dirs.slice(0, MAX_ENTRIES);

    const entries = await Promise.all(
      limited.map(async (d) => {
        const abs = path.join(canon, d.name);
        const flags = await detectEntryFlags(abs);
        return {
          name: d.name,
          isDirectory: true as const,
          hasLudus: flags.hasLudus,
          hasMarker: flags.hasMarker,
          writable: projectsRootCanon ? isWritable(abs, projectsRootCanon) : false,
        };
      })
    );

    // Current-dir flags (for the footer button's enable logic)
    const selfFlags = await detectEntryFlags(canon);
    const selfWritable = projectsRootCanon ? isWritable(canon, projectsRootCanon) : false;

    const canonBrowseRoot = await fs.realpath(config.browseRoot);
    const parent = canon === canonBrowseRoot ? null : path.dirname(canon);

    res.json({
      path: canon,
      parent,
      entries,
      truncated,
      totalCount: dirs.length,
      self: {
        hasLudus: selfFlags.hasLudus,
        hasMarker: selfFlags.hasMarker,
        writable: selfWritable,
        isEmpty: entries.length === 0 && dirs.length === 0,
      },
      browseRoot: canonBrowseRoot,
      projectsRoot: projectsRootCanon || config.projectsRoot,
    });
  })
);

// ─── POST /api/fs/mkdir ─────────────────────────────────────────────

const NAME_REGEX = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}[A-Za-z0-9]$|^[A-Za-z0-9]$/;

const mkdirSchema = z.object({
  parent: z.string().min(1),
  name: z.string().min(1),
});

router.post(
  '/mkdir',
  asyncHandler(async (req, res) => {
    const parsed = mkdirSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError('Validation failed');
    }
    const { parent, name } = parsed.data;

    if (!NAME_REGEX.test(name)) {
      throw new ValidationError(
        'Invalid name — use letters, digits, "_", "-", "."; no leading/trailing dot or space'
      );
    }

    // Parent must be inside the write sandbox (not just browse).
    const canonParent = await assertInSandbox(parent, config.projectsRoot);
    const target = path.join(canonParent, name);

    // Belt-and-suspenders: re-verify target after join (name was regex-gated
    // already, but this catches config edge cases).
    const canonProjectsRoot = await fs.realpath(config.projectsRoot);
    if (
      target !== canonProjectsRoot &&
      !target.startsWith(canonProjectsRoot + path.sep)
    ) {
      throw new ValidationError('Target outside sandbox');
    }

    try {
      await fs.mkdir(target, { recursive: false });
    } catch (e) {
      const err = e as NodeJS.ErrnoException;
      if (err.code === 'EEXIST') {
        throw new ConflictError(`Folder already exists: ${name}`);
      }
      throw err;
    }

    res.status(201).json({ path: target });
  })
);

export default router;
