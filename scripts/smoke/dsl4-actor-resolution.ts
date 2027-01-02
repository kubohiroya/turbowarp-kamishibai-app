import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {cpus, release} from 'node:os';
import {strFromU8, unzipSync} from 'fflate';
import {createTurboWarpRuntimeHost} from '@kubohiroya/turbowarp-runtime-adapter';
import {createDsl4TurboWarpActorPlatform} from '../../dist/dsl4/platform/turbowarp-actor-adapter.js';
import {createDsl4TurboWarpChoicePointer} from '../../dist/dsl4/platform/turbowarp-choice-pointer.js';

const require = createRequire(import.meta.url);
const VM = require('scratch-vm/src/virtual-machine');
const Sprite = require('scratch-vm/src/sprites/sprite');
const Blocks = require('scratch-vm/src/engine/blocks');
const indexed = process.argv.includes('--indexed');
const samples = 101;
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
console.log(
  JSON.stringify({
    indexed,
    samples,
    node: process.version,
    os: release(),
    cpu: cpus()[0]?.model,
    lock: digest(readFileSync('pnpm-lock.yaml')),
  }),
);

function fixture(shape: string, n: number, compiler: boolean, names?: string[]) {
  const start = performance.now();
  const vm = new VM();
  vm.setCompilerOptions({enabled: compiler});
  const {runtime} = vm;
  const ids: string[] = [];
  let lookups = 0;
  let copies = 0;
  let owner: InstanceType<typeof Sprite>;
  for (let i = 0; i < n; i++) {
    const original = i < 2 || shape === 'original' || (shape === 'mixed' && i % 2 === 1);
    const sprite = original ? new Sprite(new Blocks(runtime), runtime) : owner;
    const target = sprite.createClone();
    target.isStage = i === 0;
    const name = names?.[i] ?? 'actor' + i;
    if (original) sprite.name = name;
    if (i) {
      owner = sprite;
      ids.push(name);
      if (!original || shape === 'clone') {
        target.createVariable('id', 'actorName', '', false);
        target.variables.id.value = name;
      }
      const lookup = target.lookupVariableByNameAndType.bind(target);
      target.lookupVariableByNameAndType = (key: string, type: string) => {
        lookups++;
        return lookup(key, type);
      };
    }
    target.drawableID = i;
    runtime.targets.push(target);
  }
  const host = createTurboWarpRuntimeHost({runtime});
  const targets = () => {
    copies++;
    return host.targets();
  };
  const platform = createDsl4TurboWarpActorPlatform({
    runtimeHost: {runtime, targets},
    bubbleComposition: {show() {}, releaseAll() {}},
    implicitProjectActors: ids.filter(
      (_, i) => runtime.targets[i + 1].isOriginal && shape !== 'clone',
    ),
    batchActorResolution: indexed,
  });
  const context = {shape, n, compiler, setupUs: (performance.now() - start) * 1000};
  function measure(operation: string, run: () => unknown, expected: unknown) {
    copies = lookups = 0;
    const initial = performance.now();
    const first = run();
    const firstUs = (performance.now() - initial) * 1000;
    const counts = {copies, lookups};
    assert.deepEqual(first, expected);
    for (let j = 0; j < 20; j++) run();
    const times = [];
    global.gc?.();
    const before = process.memoryUsage().heapUsed;
    for (let j = 0; j < samples; j++) {
      const t = performance.now();
      run();
      times.push((performance.now() - t) * 1000);
    }
    const heapDelta = process.memoryUsage().heapUsed - before;
    assert.deepEqual(run(), expected);
    times.sort((a, b) => a - b);
    console.log(
      JSON.stringify({
        ...context,
        operation,
        ...counts,
        firstUs,
        medianUs: times[50],
        p95Us: times[95],
        heapDelta,
      }),
    );
  }
  const resolve = platform.resolveActor;
  const batch = (actorIds: readonly string[]) =>
    indexed ? platform.resolveActors(actorIds) : actorIds.map(resolve);
  measure(
    'save',
    () => [targets().find((t) => t === runtime.targets[0]), ...batch(ids)],
    runtime.targets,
  );
  measure(
    'scene',
    () => {
      const actors = batch(ids);
      for (const actor of actors) platform.host.hideActor(actor);
      return actors.length;
    },
    ids.length,
  );
  for (const pos of new Set([0, Math.floor(ids.length / 2), ids.length - 1, ids.length])) {
    const target = runtime.targets[pos + 1];
    measure(
      'reverse-' + pos,
      () =>
        indexed ? platform.findActorId(ids, target) : ids.find((id) => resolve(id) === target),
      ids[pos],
    );
  }
  if (ids.length >= 8) {
    const last = runtime.targets.at(-1);
    const name = ids.at(-1)!;
    const variable = last.variables.id;
    const rename = (next: string) => {
      if (variable) variable.value = next;
      else last.sprite.name = next;
    };
    measure(
      'rename',
      () => {
        rename('renamed');
        const missing = batch(ids).at(-1) === null;
        rename(name);
        return missing && batch(ids).at(-1) === last;
      },
      true,
    );
    for (const loops of [1, 4, 8]) {
      const frames = runtime.targets.slice(-loops);
      measure(
        'loop-bindings-' + loops,
        () =>
          frames.map((target: unknown) =>
            indexed ? platform.findActorId(ids, target) : ids.find((id) => resolve(id) === target),
          ),
        ids.slice(-loops),
      );
    }
  }
  const canvas = Object.assign(new EventTarget(), {
    clientWidth: 480,
    clientHeight: 360,
    style: {cursor: ''},
    getBoundingClientRect: () => ({left: 0, top: 0, width: 480, height: 360}),
  });
  let overlay = false;
  const pointer = createDsl4TurboWarpChoicePointer({
    renderer: {
      canvas,
      getDrawableOrder: (id: number) => id,
      pick: (_x: number, _y: number, _w?: number, _h?: number, list?: number[]) =>
        overlay && !list ? n - 1 : 1,
    },
    targets,
    resolveActor: resolve,
    ...(indexed ? {resolveActors: platform.resolveActors} : {}),
  });
  assert(pointer);
  let chosen: string | undefined;
  const stop = pointer.source.subscribeActorTouchCandidate(({actorId}) => {
    chosen = actorId;
  });
  measure(
    'drawable-order',
    () =>
      targets()
        .map((t) => (t as {drawableID: number}).drawableID)
        .filter((id) => id !== n - 1 && id >= 0)
        .sort((a, b) => a - b).length,
    n - 1,
  );
  for (const c of [2, 8, 16, 32]) {
    if (c >= ids.length) continue;
    for (overlay of [false, true]) {
      const end = pointer.begin({
        actors: ids.slice(0, c),
        labelActors: overlay ? ids.slice(-Math.min(c, ids.length - c)) : [],
      });
      for (const type of ['pointermove', 'pointerdown']) {
        const event = Object.assign(new Event(type), {clientX: 20, clientY: 20, button: 0});
        measure(
          type + '-' + c + (overlay ? '-overlay' : ''),
          () => {
            chosen = undefined;
            canvas.style.cursor = '';
            canvas.dispatchEvent(event);
            return type === 'pointermove' ? canvas.style.cursor : chosen;
          },
          type === 'pointermove' ? 'pointer' : ids[0],
        );
      }
      end();
    }
  }
  stop();
  platform.dispose();
  vm.quit();
}

for (const file of process.argv.slice(2).filter((path) => path.endsWith('.sb3'))) {
  const bytes = readFileSync(file);
  const project = JSON.parse(
    strFromU8(unzipSync(bytes, {filter: (f) => f.name === 'project.json'})['project.json']!),
  );
  const names = project.targets.map((t: {name: string}) => t.name);
  assert(project.targets[0].isStage);
  console.log(JSON.stringify({file: file.split('/').at(-1), sha256: digest(bytes), names}));
  fixture('original', names.length, false, names);
}
for (const compiler of [false, true])
  for (const n of [10, 50, 100, 250])
    for (const shape of ['original', 'mixed', 'clone']) fixture(shape, n, compiler);
