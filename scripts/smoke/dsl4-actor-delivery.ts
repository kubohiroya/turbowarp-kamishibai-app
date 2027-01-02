import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {setImmediate} from 'node:timers/promises';
import {buildSync} from 'esbuild';
import {createTurboWarpRuntimeHost} from '@kubohiroya/turbowarp-runtime-adapter';
import {createDsl4TurboWarpActorPlatform} from '../../dist/dsl4/platform/turbowarp-actor-adapter.js';

// Load optional experiment inputs only here. No provider or experimental Loader ships with the app.
const [packages, loader] = process.argv.slice(2);
assert(
  packages && loader,
  'Supply the directory of built extension checkouts and the Loader checkout',
);
const extension = (name: string) =>
  import(
    pathToFileURL(path.resolve(packages, 'turbowarp-' + name, 'lib-module/bundle-module.js')).href
  );
const clones = await extension('clones');
const events = await extension('events');
const values = await extension('named-values');
const bundle = buildSync({
  entryPoints: [path.resolve(loader, 'src/scratch-vm/thread-execution.ts')],
  bundle: true,
  format: 'esm',
  write: false,
});
const {createThreadExecutionPort} = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0]!.contents).toString('base64')
);
const require = createRequire(import.meta.url);
const source = (name: string) => require('scratch-vm/src/' + name);
const VM = source('virtual-machine');
const Sprite = source('sprites/sprite');
const Blocks = source('engine/blocks');
const parts = {
  execute: source('engine/execute'),
  compilerExecute: source('compiler/jsexecute'),
  compatBlockUtility: source('compiler/compat-block-utility'),
};
const event = {symbolId: 'a'};
function stats(times: number[]) {
  times.sort((a, b) => a - b);
  return {medianUs: times[50], p95Us: times[95]};
}

async function run(
  n: number,
  compiler: boolean,
  indexedTargetMembership: boolean,
  hats: number,
  language: string,
) {
  const vm = new VM();
  const rt = vm.runtime;
  vm.setCompilerOptions({enabled: compiler});
  const engine = createThreadExecutionPort(rt, parts, {indexedTargetMembership});
  rt.getThreadExecutionPort = () => engine;
  const blocks = new Blocks(rt);
  const sprite = new Sprite(blocks, rt);
  sprite.name = 'Cast';
  const owner = sprite.createClone();
  rt.targets.push(owner);
  rt.setEditingTarget(owner);
  owner.createVariable('id', 'actorName', '', false);
  owner.extensionStorage = {
    kubohiroyanamedvalues: {
      version: 1,
      definitions: ['a', 'b', 'c'].map((id) => ({
        id,
        kind: 'symbol',
        name: id,
        scope: 'sprite',
        use: 'event',
      })),
    },
  };
  const scratch = {
    vm,
    extensions: {unsandboxed: true, register() {}},
    BlockType: source('extension-support/block-type'),
    ArgumentType: source('extension-support/argument-type'),
    Cast: source('util/cast'),
    translate: Object.assign(
      (v: string | {default: string}) => (typeof v === 'string' ? v : v.default),
      {language},
    ),
  };
  for (const provider of [values, events, clones]) {
    const instance = provider.createExtension(scratch);
    const name = instance.getInfo().id;
    vm.extensionManager._loadedExtensions.set(
      name,
      vm.extensionManager._registerInternalExtension(instance),
    );
  }
  assert.equal(clones.installActors, clones.installClones);
  assert.equal(clones.bundleModuleMetadata.id, 'kubohiroyaactors');
  for (let i = 0; i < hats + 1; i++) {
    const symbol = i < hats ? 'a' : 'b';
    blocks.createBlock({
      id: 'hat' + i,
      opcode: 'kubohiroyaactors_whenAddressed',
      parent: null,
      next: 'hide' + i,
      fields: {EVENT: {name: 'EVENT', value: symbol + ':' + symbol}},
      inputs: {},
      topLevel: true,
      shadow: false,
      x: 0,
      y: 0,
    });
    blocks.createBlock({
      id: 'hide' + i,
      opcode: 'looks_hide',
      parent: 'hat' + i,
      next: null,
      fields: {},
      inputs: {},
      topLevel: false,
      shadow: false,
    });
  }
  rt.emit('PROJECT_CHANGED');
  rt.greenFlag();
  const service = clones.installActors(rt);
  const from = service.forTarget(owner);
  const ref = {ownerId: owner.id};
  function add(key: string) {
    const target = owner.makeClone();
    rt.addTarget(target);
    target.variables.id.value = key;
    assert.equal(service.forTarget(target).registerKey(key).ok, true);
    return target;
  }
  const key = 'actor' + (n - 1);
  for (let i = 1; i < n - 1; i++) add('actor' + i);
  const target = add(key);
  const old = from.getByKey(ref, key).value;
  assert.equal(from.find('Cast', key).value, old);
  assert.equal(service.forTarget(owner).registerKey('owner').code, 'NOT_CLONE');
  assert.equal(from.read(old).value === target, false);
  assert.equal(from.getByKey(ref, ' ' + key + ' ').value, old);
  target.variables.id.value = 'edited';
  assert.equal(from.getByKey(ref, key).value, old);
  target.variables.id.value = key;
  const platform = createDsl4TurboWarpActorPlatform({
    runtimeHost: createTurboWarpRuntimeHost({runtime: rt}),
    bubbleComposition: {show() {}, releaseAll() {}},
  });
  const send = () => from.sendToKey(ref, key, event, 'hide');
  assert.deepEqual(await from.sendToKey(ref, key, {symbolId: 'c'}, 0), {ok: true, value: 0});
  assert.equal((await from.sendToKey(ref, key, {symbolId: 'invalid'}, 0)).ok, false);
  // Check the first connection without instrumenting the timed runs.
  let membershipChecks = 0;
  const includes = Array.prototype.includes;
  rt.targets.includes = function (value: unknown, fromIndex?: number) {
    if (value === target) membershipChecks++;
    return includes.call(this, value, fromIndex);
  };
  assert.equal((await send()).value, hats);
  delete rt.targets.includes;
  assert.equal(membershipChecks, indexedTargetMembership ? 0 : hats);
  rt._step();
  await setImmediate();
  const lookup = [],
    direct = [],
    accepted = [],
    finished = [];
  for (let i = -20; i < 101; i++) {
    target.setVisible(true);
    const a = performance.now();
    platform.host.hideActor(platform.resolveActor(key));
    const b = performance.now();
    assert.equal(target.visible, false);
    target.setVisible(true);
    const keyStart = performance.now();
    const result = from.getByKey(ref, key);
    const keyEnd = performance.now();
    assert.equal(result.value, old);
    const t = performance.now();
    const admission = await send();
    const u = performance.now();
    if (i < 0) {
      assert.deepEqual(admission, {ok: true, value: hats});
      assert.equal(target.visible, true);
      assert.equal(rt.threads.length, hats);
      for (const thread of rt.threads) assert.equal(!!thread.isCompiled, compiler);
    }
    rt._step();
    await setImmediate();
    const v = performance.now();
    assert.deepEqual(admission, {ok: true, value: hats});
    assert.equal(target.visible, false);
    assert.equal(rt.threads.length, 0);
    if (i >= 0) {
      lookup.push((keyEnd - keyStart) * 1000);
      direct.push((b - a) * 1000);
      accepted.push((u - t) * 1000);
      finished.push((v - t) * 1000);
    }
  }
  for (const other of rt.targets) if (other !== target) assert.equal(other.visible, true);
  // Fill the receiver and remove it while one admission is pending.
  for (let i = 0; i < 33; i++) assert.equal((await send()).value, hats);
  let settled = false;
  const removed = service.forTarget(target);
  const pending = send().finally(() => {
    settled = true;
  });
  await setImmediate();
  assert.equal(settled, false);
  rt.disposeTarget(target);
  assert.equal(removed.getByKey(ref, key).code, 'NO_TARGET');
  const replacement = add(key);
  assert.equal((await pending).code, 'STALE_REF');
  assert.equal((await from.sendTo(old, event, 'hide')).code, 'STALE_REF');
  rt._step();
  await setImmediate();
  assert.equal(replacement.visible, true);
  const provider = rt[events.EVENTS_PORT];
  provider.dispose();
  assert.equal((await send()).code, 'UNAVAILABLE');
  events.installEvents(rt);
  const connected = await send();
  assert.equal(connected.value, hats, JSON.stringify(connected));
  rt._step();
  await setImmediate();
  assert.equal(replacement.visible, false);
  const current = from.getByKey(ref, key).value;
  rt.stopAll();
  assert.equal(service.forTarget(owner).valid(current), false);
  platform.dispose();
  vm.quit();
  console.log(
    JSON.stringify({
      n,
      compiler,
      indexedTargetMembership,
      hats,
      membershipChecks,
      language,
      keyLookup: stats(lookup),
      direct: stats(direct),
      accepted: stats(accepted),
      finished: stats(finished),
    }),
  );
}
for (const compiler of [false, true])
  for (const indexed of [false, true])
    for (const n of [10, 50, 100, 250])
      for (const hats of [1, 2]) await run(n, compiler, indexed, hats, hats === 1 ? 'ja' : 'en');
