import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('../../', import.meta.url));
const source = join(root, '.github/contributors.json');
const assets = join(root, 'docs/assets/contributors');
const avatarDir = join(assets, 'avatars');
const assetUrl = 'docs/assets/contributors';
const start = '<!-- contributors:start -->';
const end = '<!-- contributors:end -->';
const buildCommand = 'node scripts/contributors/build.mjs';
const galleryLimit = 11; // plus the invitation: four full rows of three
const loginPattern = /^[A-Za-z0-9-]{1,39}$/;
const avatarPattern = /^([a-z0-9-]{1,39})\.(png|jpe?g|gif|webp|avif)$/;
const mimeTypes = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
};
const imageData = /href="data:image\/(?:png|jpeg|gif|webp|avif);base64,[A-Za-z0-9+/=]+"/g;
const placeholder = 'data:image/png;base64,AVATAR';

const kinds = {
  code: ['Code', '#e0e7ff', '#4338ca', '#312e81', '#c7d2fe'],
  docs: ['Docs', '#ccfbf1', '#0f766e', '#134e4a', '#99f6e4'],
  design: ['Design', '#fce7f3', '#be185d', '#831843', '#fbcfe8'],
  translation: ['Translation', '#fef3c7', '#92400e', '#78350f', '#fde68a'],
  bug: ['Bug report', '#ffe4e6', '#be123c', '#881337', '#fecdd3'],
  security: ['Security', '#d1fae5', '#047857', '#064e3b', '#a7f3d0'],
  idea: ['Idea', '#e0f2fe', '#0369a1', '#0c4a6e', '#bae6fd'],
  review: ['Review', '#ede9fe', '#6d28d9', '#4c1d95', '#ddd6fe'],
  maintainer: ['Maintainer', '#f4f4f5', '#3f3f46', '#27272a', '#e4e4e7'],
};
const themes = {
  light: { canvas: '#ffffff', border: '#e4e4e7', title: '#18181b', muted: '#52525b', accent: '#4f46e5', dash: '#a1a1aa' },
  dark: { canvas: '#18181b', border: '#3f3f46', title: '#fafafa', muted: '#a1a1aa', accent: '#a5b4fc', dash: '#71717a' },
};
const font = "Inter, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";
const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
const cardRect = 'x="0.5" y="0.5" width="263" height="167" rx="14"';
const inviteTitle = 'Your card here';
const inviteDescription = 'Bug reports, docs and ideas count too';

function escapeMarkup(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
  return value.replace(/[&<>"']/g, character => entities[character]);
}

function isText(value) {
  return typeof value === 'string' && value.trim().length > 0
    && !/[^\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]|[\u007F-\u009F\u2028\u2029]/u.test(value);
}

function validLink(link) {
  return isText(link) && link.startsWith('https://github.com/') && !/[\s\\]/.test(link) && URL.canParse(link);
}

function validateEntry(entry) {
  const allowedKeys = ['login', 'name', 'kinds', 'did', 'link'];
  if (!entry || typeof entry !== 'object' || Object.keys(entry).some(key => !allowedKeys.includes(key))) {
    throw new Error('Contributor entries must contain only login, name, kinds, did and link.');
  }
  if (typeof entry.login !== 'string' || !loginPattern.test(entry.login)) {
    throw new Error('Invalid login. Use 1 to 39 letters, digits or hyphens.');
  }
  const { login, name, did, link } = entry;
  if (!isText(name)) throw new Error(`Invalid name for ${login}. Use a nonempty line of text.`);
  if (!Array.isArray(entry.kinds) || !entry.kinds.length
      || entry.kinds.some(kind => typeof kind !== 'string' || !Object.hasOwn(kinds, kind))
      || new Set(entry.kinds).size !== entry.kinds.length) {
    throw new Error(`Invalid kinds for ${login}. Choose distinct kinds from ${Object.keys(kinds).join(', ')}.`);
  }
  if (!isText(did) || [...did].length > 48) {
    throw new Error(`Invalid did for ${login}. Use one line of up to 48 characters.`);
  }
  if (!validLink(link)) throw new Error(`Invalid link for ${login}. Use a URL that starts with https://github.com/.`);
}

async function loadContributors() {
  const entries = JSON.parse(await readFile(source, 'utf8'));
  if (!Array.isArray(entries)) throw new Error('Expected a contributor array in .github/contributors.json.');
  entries.forEach(validateEntry);
  if (new Set(entries.map(({ login }) => login.toLowerCase())).size !== entries.length) {
    throw new Error('Duplicate contributor login. Logins are case-insensitive.');
  }
  return entries;
}

function displayOrder(entries) {
  return [...entries.filter(entry => !entry.kinds.includes('maintainer')),
    ...entries.filter(entry => entry.kinds.includes('maintainer'))];
}

function cardStem(login) {
  const lower = login.toLowerCase();
  return lower === 'you' ? 'you.contributor' : lower;
}

function profile(login) {
  return `https://github.com/${login}`;
}

async function publicName(login) {
  try {
    const response = await fetch(`https://api.github.com/users/${login}`, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'litpage-contributor-cards' },
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) {
      const { name } = await response.json();
      if (isText(name)) return name;
    }
  } catch {
    // The login is also a usable credit if GitHub's name lookup fails.
  }
  return login;
}

async function addContributor(entries, args) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { kind: { type: 'string' }, did: { type: 'string' }, link: { type: 'string' }, name: { type: 'string' } },
  });
  if (positionals.length !== 1) {
    throw new Error(`Usage: ${buildCommand} add <login> --kind <kind> --did "..." --link <URL> [--name "..."]`);
  }
  const [login] = positionals;
  const previous = entries.find(entry => entry.login.toLowerCase() === login.toLowerCase());
  const entry = {
    login,
    name: values.name ?? previous?.name ?? login,
    kinds: [...new Set([...(previous?.kinds ?? []), values.kind])],
    did: values.did,
    link: values.link,
  };
  validateEntry(entry);
  if (values.name === undefined && !previous) entry.name = await publicName(login);
  return displayOrder([entry, ...entries.filter(item => item !== previous)]);
}

async function listFiles(directory) {
  try {
    return (await readdir(directory)).sort();
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function writeOutput(path, contents) {
  const bytes = Buffer.from(contents);
  try {
    if (bytes.equals(await readFile(path))) return;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, bytes);
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

async function downloadAvatar(login) {
  try {
    const response = await fetch(`${profile(login)}.png?size=160`, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const mime = response.headers.get('content-type')?.split(';')[0];
    const ext = Object.keys(mimeTypes).find(extension => mimeTypes[extension] === mime);
    if (!ext) throw new Error(`unsupported image type ${mime}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length) throw new Error('empty image');
    return { name: `${login}.${ext}`, bytes };
  } catch (error) {
    throw new Error(`Could not download the GitHub avatar for ${login}. Restore the cached avatar or retry online. ${error.message}`);
  }
}

function graphemes(value) {
  return Array.from(segmenter.segment(value), ({ segment }) => segment);
}

function glyphWidth(glyph, size) {
  if (/^[ .,:;'!ilI|]$/.test(glyph)) return size * 0.32;
  if (/^[MW@%&wm]$/.test(glyph)) return size * 0.92;
  if (/^[\x20-\x7e]$/.test(glyph)) return size * 0.6;
  return size * 1.05;
}

function textWidth(value, size) {
  return graphemes(value).reduce((width, glyph) => width + glyphWidth(glyph, size), 0);
}

function fittingLength(glyphs, size, maxWidth) {
  let width = 0;
  const overflow = glyphs.findIndex(glyph => (width += glyphWidth(glyph, size)) > maxWidth);
  return overflow === -1 ? glyphs.length : overflow;
}

function wrapText(value, size, maxWidth) {
  const glyphs = graphemes(value.trim().replace(/\s+/g, ' '));
  const firstLength = fittingLength(glyphs, size, maxWidth);
  if (firstLength === glyphs.length) return [glyphs.join('')];

  const firstBreak = glyphs.lastIndexOf(' ', firstLength);
  const firstEnd = firstBreak > 0 ? firstBreak : firstLength;
  const first = glyphs.slice(0, firstEnd).join('');
  const rest = glyphs.slice(firstEnd);
  if (rest[0] === ' ') rest.shift();
  if (fittingLength(rest, size, maxWidth) === rest.length) return [first, rest.join('')];

  const ellipsis = '…';
  const lastEnd = fittingLength(rest, size, maxWidth - glyphWidth(ellipsis, size));
  return [first, rest.slice(0, lastEnd).join('').trimEnd() + ellipsis];
}

function textLines(lines, { x, y, gap, size, fill, weight = 400 }) {
  const spans = lines.map((line, index) => `<tspan x="${x}" y="${y + index * gap}">${escapeMarkup(line)}</tspan>`);
  return `<text font-size="${size}" font-weight="${weight}" fill="${fill}">${spans.join('')}</text>`;
}

function badges(entry, theme) {
  const offset = theme === 'light' ? 1 : 3;
  const neutral = kinds.maintainer.slice(offset, offset + 2);
  const tags = entry.kinds.map(kind => [kinds[kind][0], ...kinds[kind].slice(offset, offset + 2)]);
  const gap = 5;
  const pillWidth = label => Math.ceil(textWidth(label, 11)) + 14;
  let x = 82;
  const maxWidth = 248 - x;
  let used = 0;
  const visible = [];
  for (const [index, tag] of tags.entries()) {
    const remaining = tags.length - index - 1;
    const nextWidth = used + (visible.length ? gap : 0) + pillWidth(tag[0]);
    const restWidth = remaining ? gap + pillWidth(`+${remaining}`) : 0;
    if (nextWidth + restWidth > maxWidth) {
      visible.push([`+${remaining + 1}`, ...neutral]);
      break;
    }
    visible.push(tag);
    used = nextWidth;
  }
  return visible.map(([label, background, color]) => {
    const width = pillWidth(label);
    const pill = `<rect x="${x}" y="64" width="${width}" height="20" rx="10" fill="${background}"/><text x="${x + width / 2}" y="78" text-anchor="middle" font-size="11" font-weight="600" fill="${color}">${label}</text>`;
    x += width + gap;
    return pill;
  }).join('\n    ');
}

function gradient(login) {
  let variant = 0;
  for (const character of login.toLowerCase()) variant = (variant * 31 + character.charCodeAt(0)) % 6;
  const [from, to] = [[0, 65], [0, 100], [15, 85], [70, 0], [100, 0], [85, 15]][variant];
  return `<linearGradient id="cover" x1="0%" y1="${from}%" x2="100%" y2="${to}%">
      <stop offset="0" stop-color="#6366f1" stop-opacity="0.38"/>
      <stop offset="1" stop-color="#14b8a6" stop-opacity="0.26"/>
    </linearGradient>`;
}

function card(entry, theme, avatar) {
  const color = themes[theme];
  const nameLines = wrapText(entry.name, 15, 230);
  const name = textLines(nameLines, { x: 16, y: 107, gap: 17, size: 15, weight: 700, fill: color.title });
  const did = textLines(wrapText(entry.did, 12, 230), { x: 16, y: nameLines.length === 2 ? 144 : 128, gap: 15, size: 12, fill: color.muted });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 264 168" width="264" height="168" role="img" aria-labelledby="title" aria-describedby="kinds">
  <title id="title">${escapeMarkup(`${entry.name}: ${entry.did}`)}</title>
  <desc id="kinds">${entry.kinds.map(kind => kinds[kind][0]).join(', ')}</desc>
  <defs>
    ${gradient(entry.login)}
    <clipPath id="card"><rect ${cardRect}/></clipPath>
    <clipPath id="avatar"><circle cx="44" cy="56" r="27"/></clipPath>
  </defs>
  <rect ${cardRect} fill="${color.canvas}"/>
  <rect width="264" height="56" clip-path="url(#card)" fill="url(#cover)"/>
  <g transform="translate(228 16)" fill="none" stroke="${color.title}" stroke-opacity="0.32" stroke-width="1.6" stroke-linecap="round">
    <rect width="20" height="20" rx="5"/>
    <path d="M5.5 8h9M5.5 12.5h5.5"/>
  </g>
  <rect ${cardRect} fill="none" stroke="${color.border}"/>
  <image x="16" y="28" width="56" height="56" href="${avatar}" clip-path="url(#avatar)" preserveAspectRatio="xMidYMid slice"/>
  <circle cx="44" cy="56" r="26.5" fill="none" stroke="${color.canvas}" stroke-width="3"/>
  <circle cx="44" cy="56" r="24.75" fill="none" stroke="${color.border}" stroke-width="0.75"/>
  <g font-family="${font}">
    ${badges(entry, theme)}
    ${name}
    ${did}
  </g>
</svg>
`;
}

function invitation(theme) {
  const color = themes[theme];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 264 168" width="264" height="168" role="img" aria-labelledby="title">
  <title id="title">${inviteTitle}: ${inviteDescription}</title>
  <rect ${cardRect} fill="${color.canvas}" stroke="${color.dash}" stroke-dasharray="5 4"/>
  <circle cx="132" cy="58" r="23" fill="none" stroke="${color.dash}" stroke-dasharray="4 3"/>
  <path d="M124 58h16m-8-8v16" fill="none" stroke="${color.accent}" stroke-width="2" stroke-linecap="round"/>
  <g font-family="${font}" text-anchor="middle">
    <text x="132" y="109" font-size="15" font-weight="700" fill="${color.title}">${inviteTitle}</text>
    <text x="132" y="129" font-size="12" fill="${color.muted}">${inviteDescription}</text>
  </g>
</svg>
`;
}

function roundAvatar(name, avatar) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="40" height="40" role="img" aria-labelledby="title">
  <title id="title">${escapeMarkup(name)}</title>
  <defs><clipPath id="avatar"><circle cx="20" cy="20" r="20"/></clipPath></defs>
  <image width="40" height="40" href="${avatar}" clip-path="url(#avatar)" preserveAspectRatio="xMidYMid slice"/>
</svg>
`;
}

function pictureLink(stem, link, alt) {
  return `<a href="${escapeMarkup(link)}"><picture><source media="(prefers-color-scheme: dark)" srcset="${assetUrl}/${stem}-dark.svg"><img src="${assetUrl}/${stem}-light.svg" width="264" alt="${escapeMarkup(alt)}"></picture></a>`;
}

function isMaintainer({ kinds: own }) {
  return own.includes('maintainer');
}

// Cards are for guests; maintainers get one quiet line below them.
function galleryBlock(everyone, inviteAlt, maintainedBy) {
  const entries = everyone.filter(entry => !isMaintainer(entry));
  const maintainers = everyone.filter(isMaintainer).map(({ login, name }) => `<a href="${profile(login)}">${escapeMarkup(name)}</a>`);
  const cards = entries.slice(0, galleryLimit).map(({ login, name, did, link }) => pictureLink(cardStem(login), link, `${name}: ${did}`));
  cards.push(pictureLink('you', 'CONTRIBUTING.md', inviteAlt));
  const older = entries.slice(galleryLimit).map(({ login, name }) =>
    `<a href="${profile(login)}"><img src="${assetUrl}/${cardStem(login)}-avatar.svg" width="40" height="40" alt="${escapeMarkup(name)}"></a>`);
  const block = ['<p align="center">', ...cards, '</p>'];
  if (older.length) block.push('<p align="center">', ...older, '</p>');
  if (maintainers.length) block.push(`<p align="center"><sub>${maintainedBy(maintainers.join(', '))}</sub></p>`);
  return block;
}

async function desiredReadmes(entries) {
  const readmes = [
    ['README.md', `${inviteTitle}: ${inviteDescription}`, names => `Maintained by ${names}`],
    ['README.ko.md', '여기에 당신의 카드가 들어갈 수 있습니다. 버그 제보, 문서, 아이디어도 환영합니다.', names => `관리자: ${names}`],
  ];
  return Promise.all(readmes.map(async ([name, inviteAlt, maintainedBy]) => {
    const path = join(root, name);
    const contents = await readFile(path, 'utf8');
    const lines = contents.split(/\r?\n/);
    const first = lines.indexOf(start);
    const last = lines.indexOf(end);
    if (first === -1 || last <= first || first !== lines.lastIndexOf(start) || last !== lines.lastIndexOf(end)) {
      throw new Error(`Restore one pair of contributor markers in ${name}, then run ${buildCommand}.`);
    }
    const newline = contents.includes('\r\n') ? '\r\n' : '\n';
    const expected = [...lines.slice(0, first + 1), ...galleryBlock(entries, inviteAlt, maintainedBy), ...lines.slice(last)].join(newline);
    return { name, path, contents, expected };
  }));
}

function makeSvgs(everyone, avatarData) {
  const entries = everyone.filter(entry => !isMaintainer(entry));
  const svgs = new Map();
  for (const theme of Object.keys(themes)) {
    svgs.set(`you-${theme}.svg`, invitation(theme));
    for (const entry of entries) {
      const login = entry.login.toLowerCase();
      svgs.set(`${cardStem(login)}-${theme}.svg`, card(entry, theme, avatarData.get(login)));
    }
  }
  for (const entry of entries.slice(galleryLimit)) {
    const login = entry.login.toLowerCase();
    svgs.set(`${cardStem(login)}-avatar.svg`, roundAvatar(entry.name, avatarData.get(login)));
  }
  return svgs;
}

async function main(args) {
  const [mode] = args;
  const add = mode === 'add';
  if (!add && !(args.length === 0 || (args.length === 1 && ['--check', '--refresh'].includes(mode)))) {
    throw new Error(`Usage: ${buildCommand} [--check | --refresh | add <login> ...]`);
  }

  const entries = await loadContributors();
  const ordered = add ? await addContributor(entries, args.slice(1)) : displayOrder(entries);
  const [readmes, assetFiles, avatarFiles] = await Promise.all([
    desiredReadmes(ordered),
    listFiles(assets),
    listFiles(avatarDir),
  ]);
  const svgFiles = new Set(assetFiles.filter(name => name.endsWith('.svg')));
  const cached = new Map();
  for (const name of avatarFiles) {
    const match = name.match(avatarPattern);
    if (!match) continue;
    const [, login] = match;
    if (!cached.has(login)) cached.set(login, []);
    cached.get(login).push(name);
  }

  if (mode === '--check') {
    const placeholders = new Map(ordered.map(({ login }) => [login.toLowerCase(), placeholder]));
    const svgs = makeSvgs(ordered, placeholders);
    const drift = readmes.filter(readme => readme.contents !== readme.expected).map(readme => readme.name);
    for (const name of avatarFiles) {
      const match = name.match(avatarPattern);
      if (!match || !placeholders.has(match[1])) drift.push(`avatars/${name}`);
    }
    for (const name of svgFiles) if (!svgs.has(name)) drift.push(name);
    for (const [name, expected] of svgs) {
      if (!svgFiles.has(name)
          || (await readFile(join(assets, name), 'utf8')).replace(imageData, `href="${placeholder}"`) !== expected) {
        drift.push(name);
      }
    }
    for (const login of new Set([...placeholders.keys(), ...cached.keys()])) {
      const expected = placeholders.has(login) ? 1 : 0;
      if ((cached.get(login)?.length ?? 0) !== expected) drift.push(`avatars/${login}.*`);
    }
    if (drift.length) {
      throw new Error(`Contributor assets are out of date (${drift.join(', ')}). Run ${buildCommand}.`);
    }
    console.log('Contributor cards are up to date.');
    return;
  }

  await mkdir(avatarDir, { recursive: true });
  const avatarData = new Map();
  const usedAvatars = new Set();
  for (const entry of ordered) {
    const login = entry.login.toLowerCase();
    const names = cached.get(login) ?? [];
    if (names.length > 1 && mode !== '--refresh') {
      throw new Error(`Multiple cached avatars for ${login}. Keep one or run ${buildCommand} --refresh.`);
    }
    const reuse = names.length && mode !== '--refresh';
    const { name, bytes } = reuse
      ? { name: names[0], bytes: await readFile(join(avatarDir, names[0])) }
      : await downloadAvatar(login);
    const ext = name.split('.').at(-1);
    if (!bytes.length) throw new Error(`Empty cached avatar for ${login}. Run ${buildCommand} --refresh.`);
    if (!reuse) await writeOutput(join(avatarDir, name), bytes);
    usedAvatars.add(name);
    avatarData.set(login, `data:${mimeTypes[ext]};base64,${bytes.toString('base64')}`);
  }

  if (add) await writeOutput(source, JSON.stringify(ordered, null, 2) + '\n');
  const svgs = makeSvgs(ordered, avatarData);
  for (const [name, svg] of svgs) await writeOutput(join(assets, name), svg);
  for (const readme of readmes) await writeOutput(readme.path, readme.expected);
  for (const name of svgFiles) {
    if (!svgs.has(name)) await rm(join(assets, name), { force: true });
  }
  for (const names of cached.values()) {
    for (const avatar of names) {
      if (!usedAvatars.has(avatar)) await rm(join(avatarDir, avatar), { force: true });
    }
  }
  console.log(`Built contributor cards for ${ordered.length} people.`);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
