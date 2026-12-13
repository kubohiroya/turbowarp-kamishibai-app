const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Only an explicit project setting skips the title; other works keep their existing startup. */
export function readDsl4ProjectStartup(project: unknown): 'title' | 'story' {
  if (!record(project) || !record(project.extensionStorage)) return 'title';
  const storage = project.extensionStorage;
  const bundle = record(storage.kubohiroyakamishibai4) ? storage.kubohiroyakamishibai4 : {};
  const components = record(bundle.components) ? bundle.components : {};
  const bundled = components.kubohiroyakamishibairuntime4;
  const direct = storage.kubohiroyakamishibairuntime4;
  // Bundle hosts expose a non-enumerable alias under the component's original extension id.
  if (bundled !== undefined && direct !== undefined && bundled !== direct) return 'title';
  const component = bundled ?? direct;
  return record(component) &&
    record(component.application) &&
    component.application.mode === 'story' &&
    component.application.startup === 'story'
    ? 'story'
    : 'title';
}

/** PROJECT_LOADED can precede a host's load-transaction commit. Wait only for that known guard. */
export async function readDsl4LoadedProject(
  read: () => string,
  isCurrent: () => boolean,
  delay: () => Promise<void> = () => new Promise((resolve) => setTimeout(resolve, 20)),
): Promise<unknown | undefined> {
  for (let attempt = 0; attempt < 250 && isCurrent(); attempt++) {
    try {
      const project: unknown = JSON.parse(read());
      return isCurrent() ? project : undefined;
    } catch (error) {
      if (
        !(error instanceof Error) ||
        error.message !== 'Wait for project loading to finish before saving'
      )
        throw error;
      await delay();
    }
  }
  if (isCurrent()) throw new Error('Project loading did not settle before story startup');
}
