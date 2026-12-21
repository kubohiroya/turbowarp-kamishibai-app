/**
 * Gives a generated static bundle the `dispose()` the extension loader calls when it unloads the
 * extension, which it does before every project load.
 *
 * The toolchain's classic bundles have none, and not every member can end itself: SVG Text and
 * Runtime Expression keep their cleanup private, and the Kamishibai runtime has none. A member left
 * behind goes on listening to the runtime. When the next project has loaded it registers its block
 * editors again, which the new bundle has already done, so the load fails; and a left Kamishibai
 * runtime would start the story a second time. The bundle already stands between its members and
 * the host, so it keeps what they registered there and takes it back.
 */
import assert from 'node:assert/strict';

const lifecycleSource = `  /** What the members registered with the host, taken back by the bundle's dispose(). */
  const bundleLifecycle = (() => {
    const removers = new Set();
    const listeners = new Set();
    let disposed = false;
    const attempt = (run) => {
      try {
        run();
      } catch (error) {
        console.error('[' + BUNDLE_ID + '] A bundle member could not be cleaned up.', error);
      }
    };
    /** The block editor API, keeping the disposer of each registration. */
    const blockEditors = (api) => api && new Proxy({}, {
      get(_target, property) {
        const value = Reflect.get(api, property, api);
        if (typeof value !== 'function') return value;
        if (!String(property).startsWith('register')) return value.bind(api);
        return (...args) => {
          if (disposed) return () => {};
          const remove = value.apply(api, args);
          if (typeof remove !== 'function') return remove;
          const removeOnce = (...removeArgs) => {
            if (!removers.delete(removeOnce)) return undefined;
            return remove(...removeArgs);
          };
          removers.add(removeOnce);
          return removeOnce;
        };
      },
    });
    /** A method of the VM or its runtime, keeping the event listeners added through it. */
    const hostMethod = (emitter, property, method) => {
      if (['on', 'once', 'addListener', 'prependListener', 'prependOnceListener'].includes(property)) {
        return (event, listener) => {
          if (disposed) return emitter;
          const result = method.call(emitter, event, listener);
          listeners.add({emitter, event, listener});
          return result;
        };
      }
      if (['off', 'removeListener'].includes(property)) {
        return (event, listener) => {
          for (const entry of [...listeners].reverse()) {
            if (entry.emitter !== emitter || entry.event !== event || entry.listener !== listener) continue;
            listeners.delete(entry);
            break;
          }
          return method.call(emitter, event, listener);
        };
      }
      return method.bind(emitter);
    };
    const dispose = async (members) => {
      if (disposed) return;
      disposed = true;
      const ended = members.map((member) => {
        try {
          return Promise.resolve(member.dispose?.());
        } catch (error) {
          return Promise.reject(error);
        }
      });
      // A member without a dispose() of its own cleans up when its runtime ends, and for the
      // members that is now: they will not hear the runtime's own event.
      for (const entry of [...listeners]) {
        if (entry.event === 'RUNTIME_DISPOSED' && listeners.has(entry)) attempt(() => entry.listener());
      }
      for (const {emitter, event, listener} of listeners) attempt(() => emitter.removeListener(event, listener));
      listeners.clear();
      for (const remove of [...removers].reverse()) attempt(remove);
      // The project that is about to load does not depend on how the old members ended.
      for (const result of await Promise.allSettled(ended)) {
        if (result.status === 'rejected') attempt(() => { throw result.reason; });
      }
    };
    return {blockEditors, hostMethod, dispose};
  })();

`;

const disposeSource = `
    dispose() {
      return bundleLifecycle.dispose([...components.values()].reverse());
    }
`;

function replaceExactly(source: string, search: string, replacement: string, count: number) {
  const parts = source.split(search);
  assert.equal(
    parts.length - 1,
    count,
    `The generated bundle no longer has ${count} of: ${search.trim()}`,
  );
  return parts.join(replacement);
}

/** Adds the bundle's `dispose()`; throws if the toolchain's output no longer has the places it needs. */
export function addBundleDisposal(source: string) {
  const className = '  class StaticExtensionBundle {\n';
  const classStart = source.lastIndexOf(className);
  assert(classStart >= 0, 'The generated bundle has no StaticExtensionBundle class.');
  // Once the toolchain writes one itself, this module has to go.
  assert(
    !/^ {4}(?:async )?dispose\(/mu.test(source.slice(classStart)),
    'The generated bundle already has a dispose(); remove addBundleDisposal.',
  );
  // The members' own code lies between the two parts of the bundle and must stay as it is.
  const membersStart = source.indexOf('\nloadComponent(');
  assert(membersStart >= 0, 'The generated bundle loads no member.');
  let host = source.slice(0, membersStart);
  host = replaceExactly(
    host,
    '  const createComponentGui = (componentId) => {\n',
    `${lifecycleSource}  const createComponentGui = (componentId) => {\n`,
    1,
  );
  host = replaceExactly(
    host,
    'const api = baseGui && baseGui.blockEditors;',
    'const api = bundleLifecycle.blockEditors(baseGui && baseGui.blockEditors);',
    1,
  );
  // One for the runtime and one for the VM.
  host = replaceExactly(
    host,
    "        const value = Reflect.get(target, property, target);\n        return typeof value === 'function' ? value.bind(target) : value;\n",
    "        const value = Reflect.get(target, property, target);\n        return typeof value === 'function' ? bundleLifecycle.hostMethod(target, property, value) : value;\n",
    2,
  );
  const bundle = replaceExactly(
    source.slice(classStart),
    '      this.delegates = new Map();\n    }\n',
    `      this.delegates = new Map();\n    }\n${disposeSource}`,
    1,
  );
  return host + source.slice(membersStart, classStart) + bundle;
}
