import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { fetchMusic } from '../scripts/music/fetch.mjs';

const tracks = [
  { id: '1', title: 'One', url: 'https://example.test/1.mp3' },
  { id: '2', title: 'Two', url: 'https://example.test/2.mp3' },
];
const audio = (text) => new Response(text, { status: 200, headers: { 'content-type': 'audio/mpeg' } });
const folder = async () => path.join(await mkdtemp(path.join(tmpdir(), 'music-')), 'music');

describe('the music download', () => {
  it('saves each shortlisted track under its id', async () => {
    const dir = await folder();
    const fetch = vi.fn(async (url) => audio(`bytes of ${url}`));
    await fetchMusic({ tracks, dir, fetch });
    expect((await readdir(dir)).sort()).toEqual(['1.mp3', '2.mp3']);
    expect(await readFile(path.join(dir, '2.mp3'), 'utf8')).toBe('bytes of https://example.test/2.mp3');
  });

  it('leaves a track it already has', async () => {
    const dir = await folder();
    await fetchMusic({ tracks, dir, fetch: async () => audio('first') });
    const fetch = vi.fn(async () => audio('second'));
    await fetchMusic({ tracks, dir, fetch });
    expect(fetch).not.toHaveBeenCalled();
    expect(await readFile(path.join(dir, '1.mp3'), 'utf8')).toBe('first');
  });

  it('downloads again over an empty file', async () => {
    const dir = await folder();
    await fetchMusic({ tracks, dir, fetch: async () => audio('first') });
    await writeFile(path.join(dir, '1.mp3'), '');
    await fetchMusic({ tracks, dir, fetch: async () => audio('again') });
    expect(await readFile(path.join(dir, '1.mp3'), 'utf8')).toBe('again');
  });

  it.each([
    ['a failed request', async () => new Response('no', { status: 404 }), /One.*404/],
    ['a page instead of audio', async () => new Response('<html>', { headers: { 'content-type': 'text/html' } }), /One.*text\/html/],
    ['an empty file', async () => audio(''), /One.*empty/],
  ])('refuses %s, naming the track, and keeps no file', async (_, fetch, message) => {
    const dir = await folder();
    await expect(fetchMusic({ tracks, dir, fetch })).rejects.toThrow(message);
    expect(await readdir(dir)).toEqual([]);
  });
});
