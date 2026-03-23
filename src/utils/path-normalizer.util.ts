import { VersioningType } from '@nestjs/common';

export interface VersioningSnapshot {
  type?: VersioningType;
  prefix?: string | false;
}

type PathValue = string | string[] | undefined;

export function normalizePath(...segments: Array<string | undefined>): string {
  const joined = segments
    .filter((segment) => segment !== undefined && segment !== null)
    .join('/')
    .replace(/\/+/g, '/')
    .replace(/\/\?/g, '?')
    .replace(/\/+$/g, '');

  if (!joined || joined === '/') {
    return '/';
  }

  const withLeadingSlash = joined.startsWith('/') ? joined : `/${joined}`;
  return withLeadingSlash.replace(/\{([^}]+)\}/g, ':$1');
}

export function toPathVariants(pathValue: PathValue): string[] {
  if (Array.isArray(pathValue)) {
    return pathValue.length ? pathValue : [''];
  }

  return [pathValue ?? ''];
}

export function toVersionVariants(
  versionValue: string | number | symbol | Array<string | number | symbol> | undefined,
): Array<string | number | symbol | undefined> {
  if (versionValue === undefined) {
    return [undefined];
  }

  if (Array.isArray(versionValue)) {
    return versionValue.length ? versionValue : [undefined];
  }

  return [versionValue];
}

export function buildVersionPrefix(
  version: string | number | symbol | undefined,
  versioning?: VersioningSnapshot,
): string {
  if (
    version === undefined ||
    typeof version === 'symbol' ||
    versioning?.type !== VersioningType.URI
  ) {
    return '';
  }

  const prefix =
    versioning?.prefix === false ? '' : (versioning?.prefix ?? 'v').toString();

  return normalizePath(`${prefix}${String(version)}`);
}

export function cleanComparablePath(path: string): string {
  return normalizePath(path.split('?')[0]).toLowerCase();
}
