import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentVersion, versionModuleImports, versionPageAssets } from './lib/asset-versions.js';
import { gamePageMeta, pageWithMeta, previewImage, videoPageMeta } from './lib/site-pages.js';

/**
 * Builds the published site: the app files, plus a page per game (g/<slug>/) and per catalog video
 * (w/<video ID>/) that differ from the app's index.html only by their link-preview tags.
 * Usage: node scripts/build-site.js [output folder, default _site]
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(process.argv[2] ?? join(ROOT, '_site'));
const SITE_FILES = ['index.html', 'style.css', 'favicon.svg', 'js', 'data'];
const PAGE_BASE = '../../';

const modules = (await readdir(join(ROOT, 'js'))).filter(name => name.endsWith('.js')).sort();
const moduleSources = await Promise.all(modules.map(name => readFile(join(ROOT, 'js', name), 'utf8')));
const version = contentVersion([
    ...await Promise.all(['style.css', 'favicon.svg'].map(file => readFile(join(ROOT, file)))),
    ...moduleSources,
]);
const template = versionPageAssets(await readFile(join(ROOT, 'index.html'), 'utf8'), version);
const { games } = JSON.parse(await readFile(join(ROOT, 'data', 'games.json'), 'utf8'));

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
for (const file of SITE_FILES) {
    await cp(join(ROOT, file), join(OUT, file), { recursive: true });
}
await writeFile(join(OUT, 'index.html'), template);
for (const [index, name] of modules.entries()) {
    await writeFile(join(OUT, 'js', name), versionModuleImports(moduleSources[index], version));
}

let pageCount = 0;
for (const game of games) {
    const catalog = JSON.parse(await readFile(join(ROOT, 'data', 'games', `${game.slug}.json`), 'utf8'));
    const languages = catalog.languages ?? ['jp'];
    const cover = game.cover ? previewImage(game.cover, catalog.videos.picture[game.cover]?.maxres) : null;
    await writePage(join('g', game.slug), gamePageMeta(game, cover));

    for (const pair of catalog.pairs) {
        // Catalogs from before several voice languages have a single Japanese voice.
        const withVoices = { ...pair, voices: pair.voices ?? { jp: pair.voice } };
        const image = previewImage(pair.picture.id, pair.picture.maxres);
        await writePage(join('w', pair.picture.id), videoPageMeta(withVoices, game.name, languages, image));
    }
}

console.log(`Built ${pageCount} pages into ${OUT}, app files at version ${version}`);

async function writePage(path, meta) {
    await mkdir(join(OUT, path), { recursive: true });
    await writeFile(join(OUT, path, 'index.html'), pageWithMeta(template, { ...meta, base: PAGE_BASE }));
    pageCount += 1;
}
