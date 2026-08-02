import path from "node:path";
import { fileURLToPath } from "node:url";
import { openClawRootFs, openClawRootFsSync } from "./openclaw-root.fs.runtime.js";

const CORE_PACKAGE_NAMES = new Set(["openclaw"]);
const packageMarkerCache = new Map<string, boolean>();
const packageRootCache = new Map<string, string | null>();
const argv1CandidateCache = new Map<string, string[]>();

/**
 * A renamed/scoped fork (e.g. published under a different npm scope) still
 * ships the same `bin.openclaw` entry, so that's the identity check that
 * survives a package name change. `name` stays as a fast-path for the
 * unmodified upstream package.
 */
function isOpenClawPackageManifest(raw: string): boolean {
  const parsed = JSON.parse(raw) as { name?: unknown; bin?: unknown };
  if (typeof parsed.name === "string" && CORE_PACKAGE_NAMES.has(parsed.name)) {
    return true;
  }
  return typeof parsed.bin === "object" && parsed.bin !== null && "openclaw" in parsed.bin;
}

async function readIsOpenClawPackage(dir: string): Promise<boolean> {
  const packageJsonPath = path.join(path.resolve(dir), "package.json");
  if (packageMarkerCache.has(packageJsonPath)) {
    return packageMarkerCache.get(packageJsonPath) ?? false;
  }
  try {
    const isMatch = isOpenClawPackageManifest(
      await openClawRootFs.readFile(packageJsonPath, "utf-8"),
    );
    packageMarkerCache.set(packageJsonPath, isMatch);
    return isMatch;
  } catch {
    packageMarkerCache.set(packageJsonPath, false);
    return false;
  }
}

function readIsOpenClawPackageSync(dir: string): boolean {
  const packageJsonPath = path.join(path.resolve(dir), "package.json");
  if (packageMarkerCache.has(packageJsonPath)) {
    return packageMarkerCache.get(packageJsonPath) ?? false;
  }
  try {
    const isMatch = isOpenClawPackageManifest(
      openClawRootFsSync.readFileSync(packageJsonPath, "utf-8"),
    );
    packageMarkerCache.set(packageJsonPath, isMatch);
    return isMatch;
  } catch {
    packageMarkerCache.set(packageJsonPath, false);
    return false;
  }
}

async function findPackageRoot(startDir: string, maxDepth = 12): Promise<string | null> {
  for (const current of iterAncestorDirs(startDir, maxDepth)) {
    if (await readIsOpenClawPackage(current)) {
      return current;
    }
  }
  return null;
}

function findPackageRootSync(startDir: string, maxDepth = 12): string | null {
  for (const current of iterAncestorDirs(startDir, maxDepth)) {
    if (readIsOpenClawPackageSync(current)) {
      return current;
    }
  }
  return null;
}

function* iterAncestorDirs(startDir: string, maxDepth: number): Generator<string> {
  let current = path.resolve(startDir);
  for (let i = 0; i < maxDepth; i += 1) {
    yield current;
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
}

function candidateDirsFromArgv1(argv1: string): string[] {
  const cacheKey = path.resolve(argv1);
  const cached = argv1CandidateCache.get(cacheKey);
  if (cached) {
    return [...cached];
  }
  const normalized = path.resolve(argv1);
  const candidates = [path.dirname(normalized)];

  // Resolve symlinks for version managers (nvm, fnm, n, Homebrew/Linuxbrew)
  // that create symlinks in bin/ pointing to the real package location.
  try {
    const resolved = openClawRootFsSync.realpathSync(normalized);
    if (resolved !== normalized) {
      candidates.push(path.dirname(resolved));
    }
  } catch {
    // realpathSync throws if path doesn't exist; keep original candidates
  }

  const parts = normalized.split(path.sep);
  const binIndex = parts.lastIndexOf(".bin");
  if (binIndex > 0 && parts[binIndex - 1] === "node_modules") {
    const binName = path.basename(normalized);
    const nodeModulesDir = parts.slice(0, binIndex).join(path.sep);
    candidates.push(path.join(nodeModulesDir, binName));
  }
  const deduped = dedupeCandidates(candidates);
  argv1CandidateCache.set(cacheKey, deduped);
  return [...deduped];
}

export async function resolveOpenClawPackageRoot(opts: {
  cwd?: string;
  argv1?: string;
  moduleUrl?: string;
}): Promise<string | null> {
  const candidates = buildCandidates(opts);
  const cacheKey = createPackageRootCacheKey(candidates);
  if (packageRootCache.has(cacheKey)) {
    return packageRootCache.get(cacheKey) ?? null;
  }
  for (const candidate of candidates) {
    const found = await findPackageRoot(candidate);
    if (found) {
      packageRootCache.set(cacheKey, found);
      return found;
    }
  }

  packageRootCache.set(cacheKey, null);
  return null;
}

export function resolveOpenClawPackageRootSync(opts: {
  cwd?: string;
  argv1?: string;
  moduleUrl?: string;
}): string | null {
  const candidates = buildCandidates(opts);
  const cacheKey = createPackageRootCacheKey(candidates);
  if (packageRootCache.has(cacheKey)) {
    return packageRootCache.get(cacheKey) ?? null;
  }
  for (const candidate of candidates) {
    const found = findPackageRootSync(candidate);
    if (found) {
      packageRootCache.set(cacheKey, found);
      return found;
    }
  }

  packageRootCache.set(cacheKey, null);
  return null;
}

function buildCandidates(opts: { cwd?: string; argv1?: string; moduleUrl?: string }): string[] {
  const candidates: string[] = [];

  if (opts.moduleUrl) {
    try {
      candidates.push(path.dirname(fileURLToPath(opts.moduleUrl)));
    } catch {
      // Ignore invalid file:// URLs and keep other package-root hints.
    }
  }
  if (opts.argv1) {
    candidates.push(...candidateDirsFromArgv1(opts.argv1));
  }
  if (opts.cwd) {
    candidates.push(opts.cwd);
  }

  return dedupeCandidates(candidates);
}

function dedupeCandidates(candidates: readonly string[]): string[] {
  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (seen.has(resolved)) {
      continue;
    }
    seen.add(resolved);
    deduped.push(resolved);
  }
  return deduped;
}

function createPackageRootCacheKey(candidates: readonly string[]): string {
  return candidates.join("\0");
}

export const testing = {
  clearOpenClawPackageRootCaches(): void {
    packageMarkerCache.clear();
    packageRootCache.clear();
    argv1CandidateCache.clear();
  },
};
export { testing as __testing };
