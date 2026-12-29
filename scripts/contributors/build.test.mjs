import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jT6sAAAAASUVORK5CYII=';
const gif = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const markerStart = '<!-- contributors:start -->';
const markerEnd = '<!-- contributors:end -->';
const avatarRoute = login => `https://github.com/${login}.png?size=160`;
const apiRoute = login => `https://api.github.com/users/${login}`;

function entry(login, overrides = {}) {
  return {
    login,
    name: login,
    kinds: ['code'],
    did: 'Made the first view clearer',
    link: `https://github.com/litmers-dev/litpage/pull/${login}`,
    ...overrides,
  };
}

function fixture(t, contributors) {
  const root = mkdtempSync(join(tmpdir(), 'litpage-contributors-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const script = 'scripts/contributors/build.mjs';
  const assets = 'docs/assets/contributors';
  const source = '.github/contributors.json';
  for (const dir of [dirname(script), dirname(source), `${assets}/avatars`]) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  copyFileSync(new URL('./build.mjs', import.meta.url), join(root, script));

  const read = path => readFileSync(join(root, path), 'utf8');
  const write = (path, contents) => writeFileSync(join(root, path), contents);
  const setContributors = entries => write(source, JSON.stringify(entries));
  for (const name of ['README.md', 'README.ko.md']) {
    write(name, `# ${name}\n\n${markerStart}\n${markerEnd}\n\n## License\n`);
  }
  setContributors(contributors);
  for (const { login } of contributors) {
    write(`${assets}/avatars/${login.toLowerCase()}.png`, Buffer.from(png, 'base64'));
  }

  function run(args = [], routes = {}) {
    const mock = `
      const routes = ${JSON.stringify(routes)};
      globalThis.fetch = async url => {
        const route = routes[url];
        if (!route) {
          console.error('Unexpected network request: ' + url);
          process.exit(91);
        }
        return route.image
          ? new Response(Buffer.from(route.image, 'base64'), { headers: { 'content-type': route.type } })
          : new Response(JSON.stringify(route.json), { status: route.status ?? 200 });
      };
    `;
    const result = spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(mock)}`, join(root, script), ...args], {
      cwd: tmpdir(),
      encoding: 'utf8',
      timeout: 20_000,
    });
    assert.ifError(result.error);
    assert.notEqual(result.status, 91, result.stderr);
    return result;
  }

  function expectSuccess(args, routes) {
    const result = run(args, routes);
    assert.equal(result.status, 0, result.stderr);
    return result;
  }

  function expectFailure(args, message) {
    const result = run(args);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, message);
    return result;
  }

  function snapshot() {
    const files = readdirSync(join(root, assets), { recursive: true, withFileTypes: true })
      .filter(file => file.isFile())
      .map(({ name, parentPath }) => join(parentPath, name))
      .concat([source, 'README.md', 'README.ko.md'].map(path => join(root, path)))
      .sort();
    return files.map(path => [path, readFileSync(path)]);
  }

  return {
    read,
    write,
    remove: path => rmSync(join(root, path), { force: true }),
    list: path => readdirSync(join(root, path)).sort(),
    setContributors,
    getContributors: () => JSON.parse(read(source)),
    expectSuccess,
    expectFailure,
    snapshot,
    assets,
    source,
  };
}

test('rebuilds byte-for-byte with cached avatars and detects gallery drift offline', t => {
  const first = entry('First', { kinds: ['docs'] });
  const second = entry('Second');
  const project = fixture(t, [first, second]);
  project.expectSuccess();
  const before = project.snapshot();
  project.expectSuccess();
  assert.deepEqual(project.snapshot(), before);
  project.expectSuccess(['--check']);

  const firstLight = `${project.assets}/first-light.svg`;
  project.write(`${project.assets}/avatars/stranger.png`, Buffer.from(png, 'base64'));
  project.expectFailure(['--check'], /avatars\/stranger\.png/);
  project.remove(`${project.assets}/avatars/stranger.png`);
  assert.match(project.read(firstLight), /href="data:image\/png;base64,/);
  project.write(firstLight, project.read(firstLight).replace(png, 'QUJD'));
  project.write(`${project.assets}/avatars/first.png`, Buffer.from(gif, 'base64'));
  project.expectSuccess(['--check']);
  project.write(`${project.assets}/avatars/first.png`, Buffer.from(png, 'base64'));

  project.setContributors([{ ...first, kinds: ['design'] }, second]);
  project.expectFailure(['--check'], /first-light\.svg.*Run node scripts\/contributors\/build\.mjs/);
  project.setContributors([{ ...first, did: 'Clarified the first view' }]);
  project.expectFailure(['--check'], /README\.md.*README\.ko\.md.*second-dark\.svg/);
  project.expectSuccess();
  project.expectSuccess(['--check']);
  assert.ok(!project.list(project.assets).includes('second-light.svg'));
  assert.deepEqual(project.list(`${project.assets}/avatars`), ['first.png']);

  project.remove(firstLight);
  project.expectFailure(['--check'], /first-light\.svg/);
  project.expectSuccess();
  project.write('README.ko.md', project.read('README.ko.md').replace('width="264"', 'width="200"'));
  project.expectFailure(['--check'], /README\.ko\.md/);
});

test('rejects invalid logins and links before changing the source or downloading', t => {
  const project = fixture(t, []);
  const validLink = 'https://github.com/litmers-dev/litpage/pull/1';
  for (const login of ['../bad', 'bad_name', 'valid\n', 'x'.repeat(40)]) {
    project.expectFailure(['add', login, '--kind', 'bug', '--did', 'Found a bug', '--link', validLink], /Invalid login/);
  }
  for (const link of ['http://github.com/x', 'https://github.com.evil.test/x', 'https://github.com@evil.test/x', 'javascript:alert(1)']) {
    project.expectFailure(['add', 'valid', '--kind', 'bug', '--did', 'Found a bug', '--link', link], /Invalid link/);
  }
  project.expectFailure(['add', 'valid', '--kind', 'bug', '--did', 'x'.repeat(49), '--link', validLink], /Invalid did/);
  project.expectFailure(['add', 'valid', '--kind', 'unknown', '--did', 'Found a bug', '--link', validLink], /Invalid kinds/);
  assert.deepEqual(project.getContributors(), []);
  assert.deepEqual(project.list(`${project.assets}/avatars`), []);

  project.setContributors([entry('existing'), entry('Existing')]);
  project.expectFailure(['--check'], /Duplicate contributor login/);
  project.setContributors([{ ...entry('existing'), avatar: 'ignored.png' }]);
  project.expectFailure([], /must contain only/);
});

test('escapes markup and fits long, Korean and multiple-kind labels on the cards', t => {
  const troublesome = entry('Case-Sensitive', {
    name: 'Ada <&"\'>',
    kinds: ['security', 'docs', 'translation'],
    did: 'Fixed <paths> & "quotes" and \'single quotes\'',
    link: 'https://github.com/litmers-dev/litpage/pull/123?from="<&\'',
  });
  const koreanName = '가나다라마바사아자차카타파하'.repeat(5);
  const project = fixture(t, [
    troublesome,
    entry('long', { name: 'W'.repeat(90), did: 'W'.repeat(48) }),
    entry('korean', { name: koreanName, did: 'Clarified Korean interface labels' }),
    entry('many', { kinds: ['translation', 'bug', 'security', 'docs'] }),
  ]);
  project.expectSuccess();
  project.expectSuccess(['--check']);
  const light = project.read(`${project.assets}/case-sensitive-light.svg`);
  assert.match(light, /Ada &lt;&amp;&quot;&apos;&gt;: Fixed &lt;paths&gt; &amp; &quot;quotes&quot; and &apos;single quotes&apos;/);
  assert.match(light, /aria-describedby="kinds"/);
  assert.match(light, /<desc id="kinds">Security, Docs, Translation<\/desc>/);
  assert.match(light, />Security<\/text>/);
  assert.match(light, />Docs<\/text>/);
  assert.match(light, />\+1<\/text>/);
  for (const name of ['README.md', 'README.ko.md']) {
    const readme = project.read(name);
    assert.match(readme, /\?from=&quot;&lt;&amp;&apos;"><picture><source/);
    assert.match(readme, /width="264" alt="Ada &lt;&amp;&quot;&apos;&gt;:/);
    assert.match(readme, /<\/picture><\/a>\n<a href=/);
    assert.match(readme, /## License\n$/);
  }
  const long = project.read(`${project.assets}/long-light.svg`);
  assert.match(long, /y="107">W{10,16}<\/tspan><tspan x="16" y="124">W{10,16}…<\/tspan>/);
  assert.match(long, /y="144">W{10,20}<\/tspan><tspan x="16" y="159">W{10,20}…<\/tspan>/);
  const korean = project.read(`${project.assets}/korean-dark.svg`);
  assert.ok(korean.includes(`<title id="title">${koreanName}:`));
  assert.match(korean, /y="107">[가-힣]{12,15}<\/tspan><tspan x="16" y="124">[가-힣]{12,15}…<\/tspan>/);
  assert.match(project.read(`${project.assets}/many-light.svg`), />\+[12]<\/text>/);
});

test('uses 11 large cards, then rounded profile avatars, names maintainers in a line, and reserves the invitation name', t => {
  const numbered = Array.from({ length: 12 }, (_, index) => entry(`person-${index + 1}`));
  const project = fixture(t, [entry('owner', { kinds: ['maintainer'] }), entry('YOU'), ...numbered]);
  project.expectSuccess();
  project.expectSuccess(['--check']);
  for (const name of ['README.md', 'README.ko.md']) {
    const readme = project.read(name);
    assert.equal([...readme.matchAll(/width="264"/g)].length, 12);
    assert.equal([...readme.matchAll(/width="40" height="40"/g)].length, 2);
    assert.match(readme, /pull\/YOU"><picture>.*you\.contributor-light\.svg/);
    assert.match(readme, /href="CONTRIBUTING\.md"><picture>.*\/you-light\.svg/);
    assert.match(readme, /pull\/person-10"><picture>/);
    assert.doesNotMatch(readme, /pull\/person-11"><picture>/);
    assert.match(readme, /<\/p>\n<p align="center">\n<a href="https:\/\/github\.com\/person-11"><img/);
    assert.match(readme, /<sub>[^<]+<a href="https:\/\/github\.com\/owner">owner<\/a><\/sub>/);
  }
  assert.match(project.read(`${project.assets}/person-12-avatar.svg`), /<circle cx="20" cy="20" r="20"\/>/);
  assert.ok(!project.list(project.assets).some(name => name.startsWith('owner')));
});

test('adds and updates contributors, resolves names through GitHub and refreshes cached formats', t => {
  const owner = entry('owner', { kinds: ['maintainer'] });
  const old = entry('earlier', { name: 'Preferred Credit', kinds: ['bug'] });
  const project = fixture(t, [owner, old]);
  const link = 'https://github.com/litmers-dev/litpage/issues/42';
  project.expectSuccess(['add', 'new', '--kind', 'docs', '--did', 'Clarified install steps', '--link', link], {
    [apiRoute('new')]: { json: { name: 'New Person' } },
    [avatarRoute('new')]: { image: png, type: 'image/png' },
  });
  assert.deepEqual(project.getContributors().map(({ login, name }) => [login, name]), [
    ['new', 'New Person'], ['earlier', 'Preferred Credit'], ['owner', 'owner'],
  ]);

  project.expectSuccess(['add', 'Earlier', '--kind', 'review', '--did', 'Checked the fixed flow', '--link', link]);
  assert.deepEqual(project.getContributors()[0], entry('Earlier', {
    name: 'Preferred Credit',
    kinds: ['bug', 'review'],
    did: 'Checked the fixed flow',
    link,
  }));
  project.expectSuccess(['add', 'earlier', '--kind', 'review', '--did', 'Checked the fix', '--link', link, '--name', 'Updated Credit']);
  assert.deepEqual(project.getContributors()[0].kinds, ['bug', 'review']);
  assert.equal(project.getContributors()[0].name, 'Updated Credit');
  assert.match(project.read(`${project.assets}/earlier-dark.svg`), /Updated Credit: Checked the fix/);

  project.expectSuccess(['add', 'nameless', '--kind', 'idea', '--did', 'Suggested a setup shortcut', '--link', link], {
    [apiRoute('nameless')]: { json: { name: null } },
    [avatarRoute('nameless')]: { image: png, type: 'image/png' },
  });
  assert.equal(project.getContributors()[0].name, 'nameless');
  project.expectSuccess(['--refresh'], Object.fromEntries(['owner', 'new', 'earlier', 'nameless'].map(login => [
    avatarRoute(login), { image: gif, type: 'image/gif' },
  ])));
  assert.deepEqual(project.list(`${project.assets}/avatars`), ['earlier.gif', 'nameless.gif', 'new.gif', 'owner.gif']);
  assert.match(project.read(`${project.assets}/new-light.svg`), /href="data:image\/gif;base64,/);
  project.expectSuccess();
  project.expectSuccess(['--check']);
});
