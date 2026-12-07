import {createDsl4TMPlatform} from '../../../../src/dsl4/platform/tm-model-adapter.js';
import {createDsl4ProjectTMRuntime} from '../../../../src/dsl4/platform/posenet-bundle.js';
import {
  createDsl4TMRuntimeOwner,
  installDsl4TMRuntimeOwner,
} from '../../../../src/dsl4/platform/tm-runtime-owner.js';
import {
  createDsl4ComputePreferences,
  createDsl4ComputeSettings,
  type Dsl4ComputeMode,
} from '../../../../src/dsl4/platform/compute-settings.js';
import {createDsl4PlaybackPreferences} from '../../../../src/dsl4/platform/playback-preferences.js';
import {
  createDsl4PlaybackSettings,
  type Dsl4RecognitionMirroring,
} from '../../../../src/dsl4/platform/playback-settings.js';
import type {
  TMCompositionOptions,
  createTMComposition,
} from '@kubohiroya/turbowarp-teachable-machine/composition';

// The page starts without TensorFlow.js: the owner loads the reviewed runtime from the Kamishibai
// site the first time recognition settles a compute backend, as the Standard bundle does.
const site = await fetch('/tm-runtime-site.json').then((response) => response.json());
const owner = createDsl4TMRuntimeOwner({site});
installDsl4TMRuntimeOwner(owner);
const host = {
  tmPose: owner.poseRuntime as unknown as Parameters<
    typeof createDsl4ProjectTMRuntime
  >[0]['runtime'],
  tmCompute: owner.compute as unknown as NonNullable<TMCompositionOptions['compute']>,
};
const project = await fetch('/project.json').then((response) => response.json());
const names = (await fetch('/model/files.json').then((response) => response.json())) as string[];
const files = await Promise.all(
  names.map(async (name) => {
    const response = await fetch(`/model/${name}`);
    const buffer = await response.arrayBuffer();
    return {path: name, bytes: new Uint8Array(buffer)};
  }),
);
const preferences = createDsl4ComputePreferences({globalObject: globalThis});
const mount = document.querySelector<HTMLElement>('#stage');
if (!mount) throw new Error('Stage mount is missing');
let pendingMode: Dsl4ComputeMode = 'auto';
const settings = createDsl4ComputeSettings({
  document,
  stageControls: {
    addButton(options) {
      const button = document.createElement('button');
      button.dataset.stageControl = options.id;
      button.textContent = options.label;
      button.addEventListener('click', options.onClick);
      document.querySelector('#controls')?.appendChild(button);
      return {
        update(state) {
          if (state.visible !== undefined) button.hidden = !state.visible;
        },
        focus() {
          button.focus();
        },
        dispose() {
          button.remove();
        },
      };
    },
  },
  getLocale: () => 'ja',
  preferences,
  getSelection: () => host.tmCompute.getSelection(),
  onApply: (mode) => {
    preferences.setMode(mode);
    pendingMode = mode;
  },
  onClose() {},
});
const probe = {
  isRuntimeLoaded: () => owner.isLoaded(),
  ensureRuntime: () => owner.ensure(),
  showSettings: () => settings.show('ja'),
  getPendingMode: () => pendingMode,
  getPreference: () => preferences.getMode(),
  async run(mode: Dsl4ComputeMode) {
    const runtime = createDsl4ProjectTMRuntime({
      runtime: host.tmPose,
      project,
      globalObject: globalThis,
    });
    const platform = createDsl4TMPlatform({runtime, compute: host.tmCompute, computeMode: mode});
    const composition = platform.composition as ReturnType<typeof createTMComposition>;
    try {
      const selected = await composition.selectComputeBackend(mode);
      const prepared = await platform.adapter.prepare({
        asset: {
          id: 'BrowserPose',
          kind: 'recognitionModel',
          loading: 'lazy',
          source: {type: 'file'},
        },
        files,
      });
      composition.activatePoseModel('BrowserPose');
      await composition.startCamera();
      await composition.startRecognition();
      const deadline = performance.now() + 60_000;
      let samples = 0;
      while (samples < 5) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        if (composition.currentPose() && composition.confidence() > 0) samples++;
        if (performance.now() > deadline) throw new Error(`No finite ${mode} recognition result`);
      }
      const result = {
        ...selected,
        pose: composition.currentPose(),
        confidence: composition.confidence(),
        samples,
      };
      composition.stopRecognition();
      composition.stopCamera();
      await platform.adapter.release(prepared);
      return result;
    } finally {
      await composition.releaseAll();
    }
  },
};
/**
 * Count the mirroring of the recognition input as TensorFlow.js sees it.
 *
 * `captureSquareFrame` reverses the cropped frame along axis 1 for every recognized frame while the
 * recognition input is mirrored, and does not while it is not. Counting that call is the one
 * observation that says the choice reached the extension instance the story recognizes with,
 * rather than some other instance that merely holds the same flag.
 */
function countHorizontalReverses() {
  const page = globalThis as {tf?: Record<string, unknown>};
  const real = page.tf;
  if (typeof real?.reverse !== 'function') throw new Error('TensorFlow.js is not loaded');
  // `tf.reverse` is a non-configurable export, but `captureSquareFrame` reads `globalThis.tf`
  // afresh for every frame, so counting happens on the namespace it looks up.
  let calls = 0;
  page.tf = new Proxy(real, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (property !== 'reverse' || typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        const axis = args[1];
        if (Array.isArray(axis) && axis.length === 1 && axis[0] === 1) calls++;
        return (value as (...rest: unknown[]) => unknown).apply(target, args);
      };
    },
  }) as Record<string, unknown>;
  return {
    read: () => calls,
    restore() {
      page.tf = real;
    },
  };
}

const mirroringProbe = {
  /**
   * Drive the recognition input from the playback settings screen, the way Esc does during
   * playback, and report what each orientation did to the frames and to the preview.
   */
  async run() {
    const runtime = createDsl4ProjectTMRuntime({
      runtime: host.tmPose,
      project,
      globalObject: globalThis,
    });
    const platform = createDsl4TMPlatform({runtime, compute: host.tmCompute, computeMode: 'auto'});
    const composition = platform.composition as ReturnType<typeof createTMComposition>;
    // What the runtime extension entry keeps: the choice, and the live composition it is set on.
    let chosen: Dsl4RecognitionMirroring = 'mirrored';
    const settings = createDsl4PlaybackSettings({
      document,
      mount,
      preferences: createDsl4PlaybackPreferences({globalObject: globalThis}),
      onClose() {},
      onOpenRecognition() {},
      getRecognitionMirroring: () => chosen,
      setRecognitionMirroring: (mode) => {
        chosen = mode;
        composition.setRecognitionMirroring(mode);
      },
    });
    const select = () =>
      document.querySelector<HTMLSelectElement>('[data-dsl4-settings-recognition-input]');
    const previewTransform = () => {
      const canvas = mount.querySelector<HTMLCanvasElement>('canvas[style*="position"]');
      return canvas?.style.transform ?? '';
    };
    const prepared = await platform.adapter.prepare({
      asset: {id: 'BrowserPose', kind: 'recognitionModel', loading: 'lazy', source: {type: 'file'}},
      files,
    });
    const counter = countHorizontalReverses();
    try {
      composition.activatePoseModel('BrowserPose');
      await composition.startCamera();
      await composition.startRecognition();
      settings.show({
        features: {bgm: false, effects: false, skip: false, skipDefault: false, recognition: true},
        locale: 'ja',
        context: 'playback',
      });
      const observe = async () => {
        const start = counter.read();
        const deadline = performance.now() + 20_000;
        let frames = 0;
        // Let recognition run for a fixed window, then report what it did with the frames.
        while (performance.now() < deadline && frames < 20) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          if (composition.currentPose() && composition.confidence() > 0) frames++;
        }
        return {frames, reverses: counter.read() - start};
      };
      const control = select();
      if (!control) throw new Error('The recognition input control is not offered');
      const offered = [...control.options].map((option) => ({
        value: option.value,
        label: option.textContent,
      }));
      const mirrored = {
        chosen,
        value: control.value,
        preview: previewTransform(),
        ...(await observe()),
      };
      // Choose "as it comes" the way a person does: on the screen itself.
      control.value = 'unmirrored';
      control.dispatchEvent(new Event('change'));
      const unmirrored = {
        chosen,
        value: select()?.value,
        preview: previewTransform(),
        ...(await observe()),
      };
      // And back, so the default orientation is shown to be reachable again.
      const back = select();
      if (back) {
        back.value = 'mirrored';
        back.dispatchEvent(new Event('change'));
      }
      const restored = {chosen, value: select()?.value, ...(await observe())};
      composition.stopRecognition();
      composition.stopCamera();
      await platform.adapter.release(prepared);
      return {offered, mirrored, unmirrored, restored};
    } finally {
      counter.restore();
      settings.dispose();
      await composition.releaseAll();
    }
  },
};

Object.assign(globalThis, {
  kamishibaiComputeProbe: probe,
  kamishibaiRecognitionMirroringProbe: mirroringProbe,
});
