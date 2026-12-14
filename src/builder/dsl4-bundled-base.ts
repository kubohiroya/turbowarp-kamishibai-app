import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

import {Sb3BuilderError} from './errors.js';

/**
 * The Standard base SB3 shipped inside the npm package: the frozen `kamishibai-<version>.sb3` of
 * the package's own version, copied into `dist/` by the release workflow before it packs.
 * `build-dsl4` and `preview-dsl4` use it when `--base` is omitted, so a work is built in one step
 * from its script and image folders. A development checkout writes it with `pnpm sb3:dev-base`.
 */
export const dsl4BundledBaseSb3Path = fileURLToPath(
  new URL('./generated/dsl4-standard-base.sb3', import.meta.url),
);

/** Resolve the base SB3 a DSL 4.0 build uses: the given path, else the bundled Standard base. */
export function resolveDsl4BaseSb3(
  explicitPath: string | undefined,
  {bundledPath = dsl4BundledBaseSb3Path}: {bundledPath?: string} = {},
) {
  if (explicitPath !== undefined) return explicitPath;
  if (existsSync(bundledPath)) return bundledPath;
  throw new Sb3BuilderError(
    'Missing required option: --base. This installation carries no bundled base SB3; pass a ' +
      'kamishibai-4.0.x.sb3, or in a development checkout run `pnpm sb3:dev-base` first.',
    {stage: 'cli'},
  );
}
