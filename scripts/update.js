import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { updateGame } from './lib/game-update.js';
import { fetchFeed } from './lib/rss.js';
import { checkShort } from './lib/shorts.js';
import { checkMaxresThumbnail } from './lib/thumbnails.js';
import { YouTubeApi } from './lib/youtube-api.js';
import { coverOf } from '../js/catalog.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_FILE = join(ROOT, 'config', 'games.json');
const DATA_DIR = join(ROOT, 'data');
const GAMES_DIR = join(DATA_DIR, 'games');
const SLUG = /^[a-z0-9-]+$/;
const SKIP_RSS = process.argv.includes('--skip-rss');

const key = process.env.YOUTUBE_API_KEY;
if (!key) {
    console.error('YOUTUBE_API_KEY is not set.');
    process.exit(1);
}

const { games } = JSON.parse(await readFile(CONFIG_FILE, 'utf8'));
const api = new YouTubeApi(key);
// For when YouTube's RSS feeds are down: one page of the uploads playlist instead, 1 quota unit per channel.
// A channel's uploads playlist ID is its channel ID with UU in place of UC.
const latestUploads = SKIP_RSS
    ? async channelId => (await api.listUploadIds(`UU${channelId.slice(2)}`, 1)).map(id => ({ id }))
    : fetchFeed;
const index = [];

await mkdir(GAMES_DIR, { recursive: true });

for (const game of games) {
    if (!SLUG.test(game.slug)) {
        console.error(`::error::Invalid slug "${game.slug}": use lowercase letters, digits and dashes.`);
        process.exitCode = 1;
        continue;
    }

    const file = join(GAMES_DIR, `${game.slug}.json`);
    const previous = await readJson(file);
    let catalog = previous;

    try {
        catalog = await updateGame(game, previous, { api, fetchFeed: latestUploads, checkShort, checkMaxresThumbnail });
        const changed = await writeIfChanged(file, catalog, previous);
        console.log(`${game.slug}: ${catalog.pairs.length} pairs${changed ? ', updated' : ', unchanged'}`);
    } catch (error) {
        // One broken game must not stop the others from updating.
        console.error(`::warning::${game.slug}: ${error.message}`);
    }

    if (catalog) {
        index.push({
            slug: game.slug,
            name: game.name,
            languages: catalog.languages ?? ['jp'],
            pairCount: catalog.pairs.length,
            latest: catalog.pairs[0]?.picture.publishedAt ?? null,
            cover: coverOf(catalog.pairs),
        });
    }
}

await writeIfChanged(join(DATA_DIR, 'games.json'), { games: index }, await readJson(join(DATA_DIR, 'games.json')));

async function readJson(file) {
    try {
        return JSON.parse(await readFile(file, 'utf8'));
    } catch (error) {
        if (error.code === 'ENOENT') {
            return null;
        }
        throw error;
    }
}

/** Keeps updatedAt stable when nothing else changed, so quiet runs produce no commit. */
async function writeIfChanged(file, content, previous) {
    const { updatedAt: _previousUpdatedAt, ...previousContent } = previous ?? {};
    if (previous && JSON.stringify(previousContent) === JSON.stringify(content)) {
        return false;
    }
    const output = { ...content, updatedAt: new Date().toISOString() };
    await writeFile(file, `${JSON.stringify(output, null, 2)}\n`);
    return true;
}
