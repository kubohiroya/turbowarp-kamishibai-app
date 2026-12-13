import assert from 'node:assert/strict';
import {test} from 'vitest';
import {createDsl4NavigationSession} from '../src/dsl4/navigation-session.js';
import {
  dsl4TestSourceFrontend as frontend,
  createDsl4TestProductionSourceFrontend,
} from './helpers/dsl4-test-frontend.ts';
import {requireSession, type RuntimeSessionMembers} from './helpers/result-outcome.ts';
import {requireRecord} from './helpers/require-value.ts';
import {deferred} from './helpers/async-test-helpers.ts';

class InputEvent extends Event {
  code = '';
  constructor(type: string, init: Record<string, unknown> = {}) {
    super(type, {cancelable: true});
    for (const [name, value] of Object.entries(init))
      Object.defineProperty(this, name, {value, configurable: true});
  }
}

test('settings can take ownership of a playback pause still waiting for a safe boundary', async () => {
  const first = deferred();
  const parsed = frontend.parse(
    "kamishibai: '4.0'\nscenes:\n  opening:\n    - wait: 1\n    - wait: 2\n",
  );
  assert(parsed.ok);
  const session = requireSession(
    createDsl4NavigationSession({
      storyDocument: parsed.storyDocument,
      controlProfile: 'production',
      defaultNavigationKeysEnabled: true,
      playbackNavigationBoundariesEnabled: true,
      resolveActionQuiesceMode: () => 'finish-only',
      port: {
        wait({seconds}: {seconds: number}, {signal}: {signal: AbortSignal}) {
          if (seconds === 1) return first.promise;
          return new Promise<void>((resolve) =>
            signal.addEventListener('abort', () => resolve(), {once: true}),
          );
        },
      },
    }),
  );
  const running = session.start();
  try {
    assert(session.handleKeyDown(new InputEvent('keydown', {code: 'Space'})));
    await Promise.resolve();
    const settingsPause = session.quiesce({candidateId: 2});
    first.resolve();
    await settingsPause;
    await session.whenInputIdle();
    assert.equal(requireRecord(session.getState().runtime, 'runtime').status, 'paused');
    await session.resumeQuiesce(2);
    assert.equal(requireRecord(session.getState().runtime, 'runtime').status, 'running');
  } finally {
    first.resolve();
    await session.dispose();
    await running;
  }
});

function setup(text: boolean, splitScenes = false, legacyKeys = false) {
  const parsed = frontend.parse(`kamishibai: '4.0'
${
  legacyKeys
    ? `controls:
  keymaps:
    production:
      Space: rehearsal.skipPose
      KeyP: rehearsal.skipPose
      ArrowRight: rehearsal.skipAction
      ArrowDown: rehearsal.skipScene
      ArrowLeft: history.previousAction
      ArrowUp: history.previousScene
`
    : ''
}assets: {HeroIdle: 'costume:Hero'}
actors: {Hero: HeroIdle}
scenes:
  opening:
${[1, 2, 3].map((n) => `${splitScenes && n > 1 ? `  scene${n}:\n` : ''}${text ? `    - Hero.say: {text: line${n}, waitFor: advance}` : `    - wait: ${n}`}`).join('\n')}
`);
  assert(parsed.ok, JSON.stringify(parsed.diagnostics));
  const shown: string[] = [];
  const resumes: unknown[] = [];
  const created = createDsl4NavigationSession({
    storyDocument: parsed.storyDocument,
    controlProfile: 'production',
    defaultNavigationKeysEnabled: true,
    historyNavigationAvailable: true,
    historyLimits: {maxActionEntries: 20, maxSceneVisits: 20},
    playbackNavigationBoundariesEnabled: true,
    playbackTextNavigationEnabled: text,
    speechAdvanceTypewriterEnabled: true,
    stageEdgeDoubleTapEnabled: true,
    onEvent(event) {
      if (
        event.type === 'runtime.resume' &&
        requireRecord(event.details, 'resume details').transient !== true
      )
        resumes.push(event);
    },
    port: {
      say(
        {text}: {text: string},
        {signal, previewNavigationText}: {signal: AbortSignal; previewNavigationText?: boolean},
      ) {
        shown.push(text);
        if (previewNavigationText) return;
        return new Promise<void>((resolve) =>
          signal.addEventListener('abort', () => resolve(), {once: true}),
        );
      },
      wait(_payload: unknown, {signal}: {signal: AbortSignal}) {
        return new Promise<void>((resolve) =>
          signal.addEventListener('abort', () => resolve(), {once: true}),
        );
      },
    },
  });
  assert(created.ok && 'session' in created);
  const session = requireSession(created) as RuntimeSessionMembers & {
    attach(target: EventTarget): unknown;
    attachStagePointer(target: EventTarget): unknown;
    setKeyBindings(bindings: Record<string, string>): unknown;
  };
  const document = new EventTarget();
  const stage = Object.assign(new EventTarget(), {
    ownerDocument: {
      defaultView: {
        innerWidth: 480,
        innerHeight: 360,
        KeyboardEvent: InputEvent,
        getComputedStyle: () => ({touchAction: 'auto'}),
      },
    },
    style: {touchAction: 'auto'},
    getBoundingClientRect: () => ({left: 0, right: 480, top: 0, bottom: 360}),
  });
  session.attach(document);
  session.attachStagePointer(stage);
  const running = session.start();
  async function key(code: string, extra: Record<string, unknown> = {}) {
    const event = new InputEvent('keydown', {code, ...extra});
    document.dispatchEvent(event);
    await session.whenInputIdle();
    return event;
  }
  async function doubleClick(pointerType: string) {
    for (const timeStamp of [100, 200]) {
      const init = {
        pointerType,
        pointerId: 1,
        isPrimary: true,
        button: 0,
        clientX: 475,
        clientY: 180,
      };
      for (const type of ['pointerdown', 'pointerup']) {
        const event = new InputEvent(type, init);
        Object.defineProperty(event, 'timeStamp', {value: timeStamp});
        stage.dispatchEvent(event);
      }
    }
    await session.whenInputIdle();
  }
  return {
    session,
    key,
    doubleClick,
    shown,
    resumes,
    state: () => requireRecord(session.getState().runtime, 'runtime state'),
    async dispose() {
      await session.dispose();
      await running;
    },
  };
}

for (const text of [false, true]) {
  test(`paused forward skips unselected narrative branches (${text ? 'text' : 'action'})`, async () => {
    const action = (label: string) =>
      text ? `Hero.say: {text: '${label}', waitFor: advance}` : `wait: ${label}`;
    const parsed = createDsl4TestProductionSourceFrontend({narrativeControlEnabled: true})
      .parse(`kamishibai: '4.0'
assets: {HeroIdle: 'costume:Hero'}
actors: {Hero: HeroIdle}
scenes:
  opening:
    - ${action('1')}
    - if:
        condition: false
        then:
          - ${action('99')}
        else:
          - ${action('2')}
    - ${action('3')}
`);
    assert(parsed.ok, JSON.stringify(parsed.diagnostics));
    const rendered: unknown[] = [];
    const session = requireSession(
      createDsl4NavigationSession({
        storyDocument: parsed.storyDocument,
        controlProfile: 'production',
        defaultNavigationKeysEnabled: true,
        playbackNavigationBoundariesEnabled: true,
        playbackTextNavigationEnabled: text,
        speechAdvanceTypewriterEnabled: true,
        narrativeControlEnabled: true,
        port: {
          say(
            {text}: {text: string},
            {signal, previewNavigationText}: {signal: AbortSignal; previewNavigationText?: boolean},
          ) {
            rendered.push(text);
            if (previewNavigationText) return;
            return new Promise<void>((resolve) =>
              signal.addEventListener('abort', () => resolve(), {once: true}),
            );
          },
          wait(_payload: unknown, {signal}: {signal: AbortSignal}) {
            return new Promise<void>((resolve) =>
              signal.addEventListener('abort', () => resolve(), {once: true}),
            );
          },
        },
      }),
    );
    const running = session.start();
    try {
      for (const code of ['Space', 'ArrowRight']) {
        assert(session.handleKeyDown(new InputEvent('keydown', {code})));
        await session.whenInputIdle();
      }
      const runtime = requireRecord(session.getState().runtime, 'runtime');
      assert.equal(runtime.status, 'paused');
      const actions = (
        parsed.storyDocument.scenes as {actions: {args: Record<string, unknown>}[]}[]
      )[0]!.actions;
      assert.equal(
        actions[Number(runtime.actionIndex)]!.args[text ? 'text' : 'seconds'],
        text ? '2' : 2,
      );
      if (text) assert.equal(rendered.at(-1), '2');
    } finally {
      await session.dispose();
      await running;
    }
  });
  test(`paused forward keeps its state across scene boundaries (${text ? 'text' : 'action'})`, async () => {
    const fixture = setup(text, true);
    try {
      await fixture.key('Space');
      assert.equal(fixture.state().status, 'paused');
      for (const sceneId of ['scene2', 'scene3']) {
        await fixture.key('ArrowRight');
        assert.equal(fixture.state().sceneId, sceneId);
        assert.equal(fixture.state().status, 'paused');
        assert.equal(fixture.state().actionIndex, 0);
      }
    } finally {
      await fixture.dispose();
    }
  });
  for (const input of ['ArrowRight', 'mouse', 'touch']) {
    test(`forward preserves running and paused states (${text ? 'text' : 'action'}, ${input})`, async () => {
      const fixture = setup(text);
      const {session, key, doubleClick, state, shown, resumes} = fixture;
      const forward = () => (input === 'ArrowRight' ? key(input) : doubleClick(input));
      try {
        await Promise.resolve();
        assert.equal(state().status, 'running');
        await forward();
        assert.equal(state().status, 'running');
        assert.equal(state().actionIndex, 1);
        await key('Space');
        assert.equal(state().status, 'paused');
        const resumeCount = resumes.length;
        await forward();
        assert.equal(resumes.length, resumeCount, 'forward does not announce a playback resume');
        assert.equal(state().status, 'paused');
        assert.equal(state().actionIndex, 2);
        if (text) assert.equal(shown.at(-1), 'line3');
        await forward();
        assert.equal(state().status, 'paused', 'the end does not resume playback');
        await key('Space');
        assert.equal(state().status, 'running');
        assert.equal(state().actionIndex, 2);
        await key('Space', {repeat: true});
        assert.equal(state().status, 'running', 'holding the key does not toggle repeatedly');
        session.setKeyBindings({'playback.togglePause': 'KeyP'});
        await key('KeyP');
        assert.equal(state().status, 'paused');
        await key('Space');
        assert.equal(state().status, 'paused', 'the old key no longer toggles');
        await key('KeyP');
        assert.equal(state().status, 'running');
      } finally {
        await fixture.dispose();
      }
    });
  }
}

test('legacy story keys use the five playback actions and never dispatch pose-only skips', async () => {
  const fixture = setup(true, false, true);
  const {key, state, shown, session} = fixture;
  try {
    await Promise.resolve();
    assert.equal((await key('KeyP')).defaultPrevented, false);
    assert.equal(state().actionIndex, 0);
    await key('ArrowRight');
    assert.equal(state().status, 'running');
    assert.equal(shown.at(-1), 'line2');
    await key('Space');
    assert.equal(state().status, 'paused');
    await key('ArrowRight');
    assert.equal(state().status, 'paused');
    assert.equal(shown.at(-1), 'line3');
    await key('ArrowLeft');
    assert.equal(state().status, 'paused');
    assert.equal(shown.at(-1), 'line2');
    session.setKeyBindings({
      'rehearsal.skipPose': 'Space',
      'rehearsal.skipAction': 'KeyN',
    });
    assert.equal((await key('ArrowRight')).defaultPrevented, false);
    await key('KeyN');
    assert.equal(state().status, 'paused');
    assert.equal(shown.at(-1), 'line3');
    await key('Space');
    assert.equal(state().status, 'running');
    session.setKeyBindings({});
    await key('Space');
    assert.equal(state().status, 'paused');
    assert.equal((await key('KeyN')).defaultPrevented, false);
  } finally {
    await fixture.dispose();
  }
});

test('legacy scene keys and saved aliases use standard scene navigation while paused', async () => {
  const fixture = setup(true, true, true);
  const {key, state, session} = fixture;
  try {
    await Promise.resolve();
    await key('Space');
    await key('ArrowDown');
    assert.equal(state().sceneId, 'scene2');
    assert.equal(state().status, 'paused');
    await key('ArrowUp');
    assert.equal(state().sceneId, 'opening');
    assert.equal(state().status, 'paused');
    session.setKeyBindings({'rehearsal.skipScene': 'KeyS'});
    assert.equal((await key('ArrowDown')).defaultPrevented, false);
    await key('KeyS');
    assert.equal(state().sceneId, 'scene2');
    assert.equal(state().status, 'paused');
  } finally {
    await fixture.dispose();
  }
});
