import assert from 'node:assert/strict';
import {test} from 'vitest';

import {
  dsl4AppScreenRuntimeCapability,
  dsl4RuntimeEventReleasesAppScreen,
  installDsl4AppScreenBackdrops,
  isDsl4BlankStageCostume,
  readDsl4AppScreenBackdrop,
} from '../src/dsl4/app-screen-backdrops.js';

function fixture() {
  const costumes = [
    {name: 'Title', md5ext: 'title.svg'},
    {name: 'TitleRuntime', md5ext: 'title-ja.svg'},
    {name: 'Menu', md5ext: '15cd0b0d0e85b21f015869a5c7b6b8b8.svg'},
    {name: 'MenuRuntime', md5ext: '8d83ab693559c8b51c31fcda9d56b4f5.svg'},
    {name: 'Beach', md5ext: 'beach.svg'},
    {name: 'Dragon Palace', md5ext: 'palace.svg'},
  ];
  const stage = {isStage: true, costumes, currentCostume: 5};
  const project = {
    targets: [stage],
    extensionURLs: {
      kubohiroyakamishibai4: 'data:text/javascript;base64,' + btoa(dsl4AppScreenRuntimeCapability),
    },
    extensionStorage: {kubohiroyakamishibai4: {components: {}}},
  };
  const archive = Object.fromEntries(
    costumes.map(({name, md5ext}) => [
      md5ext,
      new TextEncoder().encode(
        '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="#f4fffb"/><text x="1">' +
          (name.startsWith('Title') ? 'Version 4.0.85' : name) +
          '</text></svg>',
      ),
    ]),
  );
  return {stage, project, archive};
}

test('moves the stock screens into the App while preserving the selected story backdrop', () => {
  const {stage, project, archive} = fixture();
  installDsl4AppScreenBackdrops(project, archive, {});
  assert.deepEqual(
    stage.costumes.map(({name}) => name),
    ['Beach', 'Dragon Palace'],
  );
  assert.equal(stage.currentCostume, 1);
  assert(!Object.hasOwn(archive, 'title.svg'));
  assert(Object.hasOwn(archive, 'beach.svg'));
  assert.match(
    readDsl4AppScreenBackdrop(project.extensionStorage, 'title', 'ja') ?? '',
    /^data:image\/svg\+xml;base64,/u,
  );
  assert.notEqual(
    readDsl4AppScreenBackdrop(project.extensionStorage, 'menu', 'ja'),
    readDsl4AppScreenBackdrop(project.extensionStorage, 'menu', 'en'),
  );
});

test('keeps the Stage data when a work refers to a matching costume or the runtime predates internal screens', () => {
  const custom = fixture();
  installDsl4AppScreenBackdrops(custom.project, custom.archive, {
    assets: {opening: {kind: 'backdrop', name: 'Title'}},
  });
  assert.equal(custom.stage.costumes.length, 6);
  const legacy = fixture();
  legacy.project.extensionURLs.kubohiroyakamishibai4 =
    'data:text/javascript;base64,' + btoa('// legacy runtime');
  installDsl4AppScreenBackdrops(legacy.project, legacy.archive, {});
  assert.equal(legacy.stage.costumes.length, 6);
});

test('uses only the transparent VM fallback when no project backgrounds are authored', () => {
  const {stage, project, archive} = fixture();
  stage.costumes.splice(4);
  stage.currentCostume = 3;

  installDsl4AppScreenBackdrops(project, archive, {});

  assert.equal(stage.currentCostume, 0);
  assert.equal(stage.costumes.length, 1);
  assert(isDsl4BlankStageCostume(stage.costumes[0]));
  assert(archive[stage.costumes[0]!.md5ext]);
  const title = readDsl4AppScreenBackdrop(project.extensionStorage, 'title', 'en');
  assert(title);
  assert(readDsl4AppScreenBackdrop(project.extensionStorage, 'menu', 'ja'));

  installDsl4AppScreenBackdrops(project, archive, {});
  assert.equal(stage.costumes.length, 1);
  assert.equal(readDsl4AppScreenBackdrop(project.extensionStorage, 'title', 'en'), title);

  const fallback = stage.costumes[0]!.md5ext;
  stage.costumes.push({name: 'Picture', md5ext: 'picture.svg'});
  installDsl4AppScreenBackdrops(project, archive, {});
  assert.deepEqual(stage.costumes, [{name: 'Picture', md5ext: 'picture.svg'}]);
  assert(!Object.hasOwn(archive, fallback));
});

test('keeps a held app screen through the opening setup and releases it at the first other action', () => {
  const releases = (event: unknown) => dsl4RuntimeEventReleasesAppScreen(event);
  assert.equal(releases({type: 'runtime.start'}), false);
  assert.equal(releases({type: 'scene.enter', details: {reason: 'start'}}), false);
  assert.equal(releases({type: 'action.start', details: {sceneEntry: true}}), false);
  assert.equal(releases({type: 'action.commit', details: {}}), false);
  assert.equal(releases({type: 'action.start', details: {}}), true);
  assert.equal(releases({type: 'action.start'}), true);
  for (const type of ['runtime.finish', 'runtime.fail', 'runtime.stop']) {
    assert.equal(releases({type}), true, type);
  }
  assert.equal(releases(null), false);
});
