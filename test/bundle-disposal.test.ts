import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {runInNewContext} from 'node:vm';

import {buildExtensionBundles} from '@kubohiroya/sb3-toolchain';
import {test} from 'vitest';

import {addBundleDisposal} from '../scripts/sb3/bundle-disposal.ts';

const header = (id: string) =>
  `// Name: ${id}\n// ID: ${id}\n// Description: A test member.\n// By: Test\n// License: MPL-2.0\n// Unsandboxed: required\n`;

/** Releases its editor with the runtime and restores it with the next project; has no dispose(). */
const restoringMember = `${header('restoring')}(function (Scratch) {
  'use strict';
  const {runtime} = Scratch.vm;
  const register = () => Scratch.gui.blockEditors.registerFixedInputEditor(
    {extensionId: 'restoring', editorId: 'editor', opcodes: ['restoring_say']});
  let remove = register();
  runtime.on('RUNTIME_DISPOSED', () => { remove(); remove = null; Scratch.vm.log.push('released'); });
  runtime.on('PROJECT_LOADED', () => {
    Scratch.vm.log.push('loaded');
    if (!remove) remove = register();
  });
  Scratch.vm.on('LOCALE_CHANGED', () => Scratch.vm.log.push('locale'));
  class Restoring {
    getInfo() {
      return {id: 'restoring', name: 'Restoring', blocks: [{opcode: 'say', blockType: 'command', text: 'say'}]};
    }
    say() {}
  }
  Scratch.extensions.register(new Restoring());
})(Scratch);
`;

/** Ends itself, but fails. */
const failingMember = `${header('failing')}(function (Scratch) {
  'use strict';
  class Failing {
    getInfo() {
      return {id: 'failing', name: 'Failing', blocks: [{opcode: 'say', blockType: 'command', text: 'say'}]};
    }
    say() {}
    dispose() { Scratch.vm.log.push('disposed'); throw new Error('cleanup failed'); }
  }
  Scratch.extensions.register(new Failing());
})(Scratch);
`;

function bundleSource() {
  const contents = new Map([
    ['restoring', Buffer.from(restoringMember)],
    ['failing', Buffer.from(failingMember)],
  ]);
  const members = [...contents.keys()];
  const built = buildExtensionBundles({
    extensionBundles: [
      {
        id: 'bundle',
        name: 'Bundle',
        members,
        recoveryCapsule: false,
        blockEditorRegistrations: true,
      },
    ],
    extensionContents: contents,
    extensions: members.map((id) => ({
      id,
      path: `extensions/${id}.js`,
      mediaType: 'text/javascript',
      encoding: 'base64',
      parameters: [],
    })),
    project: {
      extensions: members,
      extensionURLs: Object.fromEntries(
        members.map((id) => [id, `embedded-extension:extensions/${id}.js`]),
      ),
    },
  });
  return String(built.extensionContents.get('bundle'));
}

/** A host that, like the Editor, refuses an editor that is still registered. */
function createHost(source: string) {
  const runtime = new EventEmitter();
  const vm = Object.assign(new EventEmitter(), {runtime, log: [] as string[]});
  const editors = new Set<string>();
  const errors: unknown[][] = [];
  const load = () => {
    let extension: {getInfo(): unknown; dispose?(): Promise<void>} | undefined;
    const Scratch = {
      vm,
      extensions: {
        unsandboxed: true,
        register: (value: typeof extension) => {
          extension = value;
        },
      },
      translate: Object.assign((text: unknown) => text, {setup() {}}),
      BlockType: {COMMAND: 'command', LABEL: 'label', BUTTON: 'button', EVENT: 'event', XML: 'xml'},
      ArgumentType: {},
      gui: {
        blockEditors: Object.freeze({
          apiVersion: 1,
          registerFixedInputEditor({editorId}: {editorId: string}) {
            if (editors.has(editorId)) throw new Error('already registered');
            editors.add(editorId);
            return () => {
              editors.delete(editorId);
            };
          },
        }),
      },
    };
    runInNewContext(source, {
      Scratch,
      console: {...console, error: (...args: unknown[]) => errors.push(args)},
    });
    assert(extension);
    extension.getInfo();
    return extension;
  };
  return {runtime, vm, editors, errors, load};
}

test('a disposed bundle leaves nothing that acts in the next project', async () => {
  const {runtime, vm, editors, errors, load} = createHost(addBundleDisposal(bundleSource()));
  const first = load();
  assert.equal(editors.size, 1);

  // The order of the extension loader: dispose, end the runtime, load again, announce the project.
  await first.dispose?.();
  assert.deepEqual(vm.log.sort(), ['disposed', 'released']);
  assert.equal(editors.size, 0);
  assert.equal(runtime.eventNames().length + vm.eventNames().length, 0);
  // A member that cannot end is reported and does not stop the load.
  assert.equal(errors.length, 1);

  vm.log.length = 0;
  runtime.emit('RUNTIME_DISPOSED');
  load();
  runtime.emit('PROJECT_LOADED');
  vm.emit('LOCALE_CHANGED');
  assert.deepEqual(vm.log, ['loaded', 'locale'], 'only the new members hear the project');
  assert.equal(editors.size, 1);

  // Disposing the old one again must not take the new registration away.
  await first.dispose?.();
  assert.equal(editors.size, 1);
});

test('a bundle in use still releases and restores its editors around a project', () => {
  const {runtime, editors, load} = createHost(addBundleDisposal(bundleSource()));
  load();
  runtime.emit('RUNTIME_DISPOSED');
  assert.equal(editors.size, 0);
  runtime.emit('PROJECT_LOADED');
  assert.equal(editors.size, 1);
});

test('refuses a bundle that already has a dispose() or has changed shape', () => {
  const source = bundleSource();
  assert.throws(() => addBundleDisposal(addBundleDisposal(source)), /already has a dispose/u);
  assert.throws(
    () => addBundleDisposal(source.replace('baseGui && baseGui.blockEditors', 'other')),
    /no longer has 1 of/u,
  );
});
