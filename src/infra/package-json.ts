import path from "node:path";
import { normalizeNullableString as normalizeString } from "../shared/string-coerce.js";
import { tryReadJson } from "./json-files.js";

type PackageJson = {
  name?: unknown;
  packageManager?: unknown;
  version?: unknown;
  bin?: unknown;
};

export async function readPackageJson(root: string): Promise<PackageJson | null> {
  const parsed = await tryReadJson<unknown>(path.join(root, "package.json"));
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as PackageJson)
    : null;
}

export async function readPackageVersion(root: string): Promise<string | null> {
  return normalizeString((await readPackageJson(root))?.version);
}

export async function readPackageName(root: string): Promise<string | null> {
  return normalizeString((await readPackageJson(root))?.name);
}

export async function readPackageManagerSpec(root: string): Promise<string | null> {
  return normalizeString((await readPackageJson(root))?.packageManager);
}

/**
 * True when the package.json declares a `bin.openclaw` entry. A renamed or
 * rescoped fork still ships that entry, unlike `name`, so this is the
 * identity check that survives a package rename.
 */
export function hasOpenClawBin(pkg: PackageJson | null): boolean {
  const bin = pkg?.bin;
  return typeof bin === "object" && bin !== null && "openclaw" in bin;
}
