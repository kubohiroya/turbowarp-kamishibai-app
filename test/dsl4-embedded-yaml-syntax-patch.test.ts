import assert from 'node:assert/strict';
import {test} from 'vitest';
import {parse} from 'yaml';
import {patchKamishibaiSourceValue} from '../src/dsl4/embedded-yaml-syntax-patch.js';

const source = `# 浜辺の場面
scenes:
  beach:
    actions:
      - say:
          text: 'こんにちは'
          seconds: 1
          styles: [Dialogue]

      - wait: 2   # 間
      - say: {text: "さようなら", styles: [Dialogue,  Loud]}


      - moveTo:
          position: { x: 1,   y: 2 }
          styles: [Dialogue]
`;
type Action = {say?: Record<string, unknown>; wait?: number};
type Story = {scenes: {beach: {actions: Action[]}}};
const edit = (text: string, change: (actions: Action[]) => void) => {
  const before = parse(text) as Story,
    after = structuredClone(before);
  change(after.scenes.beach.actions);
  const result = patchKamishibaiSourceValue(text, before, after);
  assert.deepEqual(parse(result), after);
  return result;
};

test('one edited value changes only its own line', () => {
  assert.equal(
    edit(source, (actions) => (actions[0]!.say!.seconds = 7)),
    source.replace('seconds: 1', 'seconds: 7'),
  );
  assert.equal(
    edit(source, (actions) => (actions[1]!.wait = 3)).replace(/wait: 3 +# 間/u, 'wait: 2   # 間'),
    source,
  );
});

test('added and removed entries leave the other lines as written', () => {
  assert.equal(
    edit(source, (actions) => (actions[0]!.say!.voice = 'Hello')),
    source.replace('styles: [Dialogue]\n\n', 'styles: [Dialogue]\n          voice: Hello\n\n'),
  );
  const added = edit(source, (actions) => actions.push({wait: 9}));
  assert.equal(added, `${source}      - wait: 9\n`);
  const removed = edit(source, (actions) => actions.splice(2, 1));
  assert.ok(!removed.includes('さようなら'));
  for (const line of ['styles: [Dialogue]', 'wait: 2   # 間', 'position: { x: 1,   y: 2 }'])
    assert.ok(removed.includes(line), line);
  assert.ok(!removed.includes('[ Dialogue ]'));
});

test('line ends, the byte order mark and the author’s indentation stay', () => {
  const crlf = `\ufeff${source.replace(/\n/gu, '\r\n')}`;
  assert.equal(
    edit(crlf, (actions) => (actions[0]!.say!.seconds = 7)),
    crlf.replace('seconds: 1', 'seconds: 7'),
  );
  const compact = `scenes:
    beach:
        actions:
        - say:
              seconds: 1
              styles: [Dialogue]
        - wait: 2
`;
  assert.equal(
    edit(compact, (actions) => (actions[0]!.say!.seconds = 7)),
    compact.replace('seconds: 1', 'seconds: 7'),
  );
});

test('repeated lines and block text keep their place', () => {
  const repeated = `scenes:
  beach:
    actions:
${'      - wait: 1\n      - say: {styles: [Dialogue]}\n'.repeat(40)}      - text: |
          [Dialogue]
            二行目

          三行目
`;
  const at = 40;
  const lines = repeated.split('\n');
  lines[3 + at] = lines[3 + at]!.replace('wait: 1', 'wait: 5');
  assert.equal(
    edit(repeated, (actions) => (actions[at]!.wait = 5)),
    lines.join('\n'),
  );
});
