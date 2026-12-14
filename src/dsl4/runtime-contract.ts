/** Data owned by the work. Distribution origins and executable code belong to the host. */
export const dsl4PlaybackExtensionId = 'kubohiroyakamishibai4';
export const dsl4RuntimeContractKey = 'kamishibaiRuntime';

export const dsl4PlaybackCapabilities = Object.freeze([
  'direct-story-start-v1',
  'simple-speech-v1',
]);

export type Dsl4RuntimeBinding = 'embedded' | 'remote-cacheable';

export type Dsl4RuntimeContract = Readonly<{
  schemaVersion: 1;
  dsl: '4.0';
  extensionId: typeof dsl4PlaybackExtensionId;
  binding: 'remote-cacheable';
  version: string;
  requiredCapabilities: readonly string[];
}>;

export function isDsl4StableVersion(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^4\.0\.(0|[1-9]\d*)$/u.test(value) &&
    Number.isSafeInteger(Number(value.slice(4)))
  );
}

export function isDsl4RuntimeVersionPolicy(value: unknown): value is string {
  return value === 'latest-compatible' || isDsl4StableVersion(value);
}

export function parseDsl4RuntimeContract(input: unknown): Dsl4RuntimeContract {
  const c = input as Partial<Dsl4RuntimeContract> | null;
  if (
    !c ||
    c.schemaVersion !== 1 ||
    c.dsl !== '4.0' ||
    c.extensionId !== dsl4PlaybackExtensionId ||
    c.binding !== 'remote-cacheable' ||
    !isDsl4RuntimeVersionPolicy(c.version) ||
    !Array.isArray(c.requiredCapabilities) ||
    !dsl4PlaybackCapabilities.every((name) => c.requiredCapabilities?.includes(name)) ||
    c.requiredCapabilities.length > 64 ||
    !c.requiredCapabilities.every(
      (name) => typeof name === 'string' && /^[a-z][a-z0-9-]{0,95}$/u.test(name),
    ) ||
    new Set(c.requiredCapabilities).size !== c.requiredCapabilities.length ||
    Object.keys(c).some(
      (key) =>
        ![
          'schemaVersion',
          'dsl',
          'extensionId',
          'binding',
          'version',
          'requiredCapabilities',
        ].includes(key),
    )
  ) {
    throw new TypeError('Invalid DSL 4.0 remote-cacheable runtime contract');
  }
  return Object.freeze({
    schemaVersion: 1,
    dsl: '4.0',
    extensionId: dsl4PlaybackExtensionId,
    binding: 'remote-cacheable',
    version: c.version,
    requiredCapabilities: Object.freeze([...c.requiredCapabilities]),
  });
}

/** Two carriers would let a host select a different implementation from the verified one. */
export function assertDsl4RuntimeCarrier(
  project: Record<string, unknown>,
  entries: readonly string[],
) {
  if (
    !Array.isArray(project.extensions) ||
    project.extensions.filter((id) => id === dsl4PlaybackExtensionId).length !== 1 ||
    project.turboWarpPlus !== undefined ||
    project.turboWarpPlusLock !== undefined ||
    project.extensions.includes('kubohiroyakamishibairuntime4') ||
    entries.some((name) => name.endsWith('extension-manifest.json')) ||
    (project.extensionURLs !== undefined &&
      (!project.extensionURLs ||
        typeof project.extensionURLs !== 'object' ||
        Array.isArray(project.extensionURLs) ||
        Object.keys(project.extensionURLs).length !== 0))
  ) {
    throw new TypeError(
      'A remote-cacheable work needs a single Standard DSL 4.0 extension declaration without a runtime URL or manifest',
    );
  }
}
