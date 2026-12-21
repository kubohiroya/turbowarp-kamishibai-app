/**
 * The npm distribution of the Kamishibai runtime as an ordinary TurboWarp extension package.
 *
 * `@kubohiroya/sb3-toolchain` resolves a published extension from three files under `dist/`: the
 * descriptor (`extension-package.json`), the bundle it names, and the block API manifest
 * (`extension-manifest.json`). With them, an Editor can upgrade a project that embeds an older
 * Kamishibai runtime to the latest compatible release and check the blocks the project uses
 * against the new API before it loads any code.
 *
 * The bundle is the runtime an authored SB3 carries (`authored.js`). Its version is the npm
 * package version, so compatibility follows semver: a release that breaks saved projects must
 * raise the major version.
 */
import {runInNewContext} from 'node:vm';

import {createExtensionManifest} from '@kubohiroya/turbowarp-extension-manifest';
import {
  API_MANIFEST,
  DISTRIBUTION_DESCRIPTOR,
  createExtensionDistribution,
  type ExtensionDistribution,
} from '@kubohiroya/turbowarp-extension-manifest/distribution';

import {dsl4RuntimeBlockIconSvg} from '../src/dsl4/runtime-icon.ts';

export const dsl4DistributionExtensionId = 'kubohiroyakamishibai4';
/** The bundle's name beside the descriptor; the descriptor may only name files in its directory. */
export const dsl4DistributionBundleFile = `${dsl4DistributionExtensionId}.js`;
export {API_MANIFEST as dsl4DistributionApiFile, DISTRIBUTION_DESCRIPTOR as dsl4DistributionFile};

type ExtensionInfo = {
  id: string;
  name?: string;
  docsURI?: string;
  blockIconURI?: string;
  blocks: unknown[];
  menus?: Record<string, unknown>;
};

/** A value that accepts any property read or call, so module setup can run without a VM. */
function inert(): unknown {
  return new Proxy(function () {}, {
    get: (_target, key) =>
      key === Symbol.toPrimitive ? () => '' : key === 'then' ? undefined : inert(),
    apply: () => inert(),
    construct: () => inert() as object,
  });
}

/** Host objects the runtime checks to be plain objects or arrays rather than functions. */
const objectMembers = new Set([
  'runtime',
  'renderer',
  'ioDevices',
  'extensionManager',
  'storage',
  'audioEngine',
  'compilerOptions',
  'runtimeOptions',
]);
const arrayMembers = new Set(['targets', 'executableTargets', 'threads']);

function host(): object {
  const values: Record<PropertyKey, unknown> = {};
  return new Proxy(values, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === 'then') return undefined;
      if (key === Symbol.toPrimitive) return () => '';
      const name = String(key);
      if (arrayMembers.has(name)) return (target[key] = []);
      if (objectMembers.has(name)) return (target[key] = host());
      return inert();
    },
    set(target, key, value) {
      target[key] = value;
      return true;
    },
  });
}

/**
 * Register the bundle against a stand-in Scratch and read the block definitions it declares.
 *
 * Nothing here is used for execution: the definitions are static data the bundle builds from its
 * own source. Timers are inert, so no deferred work outlives the read.
 */
export function readDsl4ExtensionInfo(source: string): ExtensionInfo {
  const registrations: {getInfo(): ExtensionInfo}[] = [];
  const Scratch = {
    ArgumentType: {
      STRING: 'string',
      NUMBER: 'number',
      BOOLEAN: 'Boolean',
      COLOR: 'color',
      ANGLE: 'angle',
      MATRIX: 'matrix',
      NOTE: 'note',
      IMAGE: 'image',
      COSTUME: 'costume',
      SOUND: 'sound',
    },
    BlockType: {
      COMMAND: 'command',
      REPORTER: 'reporter',
      BOOLEAN: 'Boolean',
      HAT: 'hat',
      EVENT: 'event',
      LABEL: 'label',
      BUTTON: 'button',
      CONDITIONAL: 'conditional',
      LOOP: 'loop',
      XML: 'xml',
    },
    TargetType: {SPRITE: 'sprite', STAGE: 'stage'},
    Cast: inert(),
    extensions: {
      unsandboxed: true,
      register: (extension: {getInfo(): ExtensionInfo}) => registrations.push(extension),
    },
    translate: Object.assign(
      (message: unknown) =>
        typeof message === 'string'
          ? message
          : String((message as {default?: unknown} | null)?.default ?? ''),
      {language: 'en', setup() {}},
    ),
    vm: host(),
    renderer: host(),
  };
  const quiet = () => {};
  const context: Record<string, unknown> = {
    Scratch,
    console: {log: quiet, info: quiet, warn: quiet, error: quiet, debug: quiet},
    setTimeout: () => 0,
    clearTimeout: quiet,
    setInterval: () => 0,
    clearInterval: quiet,
    queueMicrotask: quiet,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    structuredClone,
    atob,
    btoa,
    crypto: globalThis.crypto,
    navigator: {userAgent: 'node', language: 'en'},
  };
  context.globalThis = context;
  context.self = context;
  context.window = context;
  runInNewContext(source, context);
  if (registrations.length !== 1)
    throw new Error(`The runtime registered ${registrations.length} extensions, expected 1`);
  const info = registrations[0]!.getInfo();
  if (info.id !== dsl4DistributionExtensionId)
    throw new Error(`The runtime registered ${info.id}, expected ${dsl4DistributionExtensionId}`);
  return info;
}

const dsl4DistributionRuntimeMemberId = 'kubohiroyakamishibairuntime4';
const dsl4DistributionDocsURI =
  'https://kubohiroya.github.io/turbowarp-kamishibai-docs/4.0/turbowarp-programmer-guides/dsl-4.0-runtime-block-reference/';

/** The documentation page the bundle records for one of its members. */
function memberDocs(info: ExtensionInfo, memberId: string): string | undefined {
  for (const block of info.blocks) {
    const meta = (block as {sb3Toolchain?: {memberId?: unknown; docsURI?: unknown}} | null)
      ?.sb3Toolchain;
    if (meta?.memberId === memberId && typeof meta.docsURI === 'string') return meta.docsURI;
  }
  return undefined;
}

export type Dsl4ExtensionDistributionFiles = Readonly<{
  distribution: ExtensionDistribution;
  files: Readonly<Record<string, Uint8Array>>;
}>;

/** The three files `dist/` publishes, keyed by their name there. */
export async function createDsl4ExtensionDistributionFiles(
  packageMetadata: Readonly<Record<string, unknown>>,
  bundleSource: string,
): Promise<Dsl4ExtensionDistributionFiles> {
  const info = readDsl4ExtensionInfo(bundleSource);
  // Separators, labels and buttons are palette layout, not blocks a project can hold.
  const blocks = info.blocks.filter(
    (block) =>
      typeof block === 'object' &&
      block !== null &&
      typeof (block as {opcode?: unknown}).opcode === 'string' &&
      !['label', 'button', 'xml'].includes(String((block as {blockType?: unknown}).blockType)),
  );
  const api = new TextEncoder().encode(
    `${JSON.stringify(createExtensionManifest(info.id, {blocks, menus: info.menus ?? {}}), null, 2)}\n`,
  );
  const bundle = new TextEncoder().encode(bundleSource);
  const header = (key: string) =>
    new RegExp(`^// ${key}: (.+)$`, 'mu').exec(bundleSource.slice(0, 8192))?.[1];
  const distribution = await createExtensionDistribution(
    packageMetadata,
    {
      id: info.id,
      slug: 'kamishibai',
      name: info.name ?? 'Kamishibai',
      description: header('Description') ?? 'Run a TurboWarp Kamishibai DSL 4.0 story.',
      author: header('By') ?? 'Hiroya Kubo',
      license: packageMetadata.license,
      unsandboxed: true,
      // The bundle composes several members; the runtime member's page documents the extension.
      docsURI: memberDocs(info, dsl4DistributionRuntimeMemberId) ?? dsl4DistributionDocsURI,
      blockIconURI: `data:image/svg+xml;base64,${Buffer.from(dsl4RuntimeBlockIconSvg).toString('base64')}`,
    },
    {file: dsl4DistributionBundleFile, bytes: bundle},
    api,
  );
  return Object.freeze({
    distribution,
    files: Object.freeze({
      [DISTRIBUTION_DESCRIPTOR]: new TextEncoder().encode(
        `${JSON.stringify(distribution, null, 2)}\n`,
      ),
      [API_MANIFEST]: api,
      [dsl4DistributionBundleFile]: bundle,
    }),
  });
}
