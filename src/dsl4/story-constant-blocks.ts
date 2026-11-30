import {dsl4AuthoringBlockName} from './block-source-shared.js';

type VmBlock = {
  opcode?: unknown;
  inputs?: Record<string, {block?: unknown; shadow?: unknown} | undefined>;
  fields?: Record<string, {value?: unknown} | undefined>;
};

/** The literal text of an input, read from its shadow block in a scratch-vm block container. */
function literal(blocks: Record<string, VmBlock>, block: VmBlock, name: string): string | null {
  const input = block.inputs?.[name];
  const id = input?.block ?? input?.shadow;
  const shadow = typeof id === 'string' ? blocks[id] : undefined;
  const value = shadow?.fields?.TEXT?.value;
  return typeof value === 'string' ? value : null;
}

/**
 * The boolean story constants the project's "constant" definition blocks declare, by name. The
 * "use this part" menu lists them; a definition whose value is not a boolean is left out.
 */
export function collectDsl4BooleanConstantsFromTargets(targets: unknown): Record<string, boolean> {
  const constants: Record<string, boolean> = {};
  if (!Array.isArray(targets)) return constants;
  for (const target of targets as {blocks?: {_blocks?: unknown}}[]) {
    const blocks = target?.blocks?._blocks;
    if (!blocks || typeof blocks !== 'object') continue;
    const container = blocks as Record<string, VmBlock>;
    for (const block of Object.values(container)) {
      if (dsl4AuthoringBlockName(block?.opcode) !== 'constant') continue;
      const name = literal(container, block, 'NAME');
      const value = literal(container, block, 'VALUE');
      if (!name || (value !== 'true' && value !== 'false')) continue;
      constants[name] = value === 'true';
    }
  }
  return constants;
}
