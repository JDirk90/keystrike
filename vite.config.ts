import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';

const SONG_EXTS = new Set(['.mid', '.midi', '.musicxml', '.xml', '.mxl']);

/** A pack folder's settings file (icon, colour, artist). */
const PACK_SETTINGS_FILE = 'pack.txt';

interface DiscoveredPackFile {
  folder: string;
  relPath: string;
}

interface DiscoveredSongFile {
  name: string;
  relPath: string;
  folder?: string;
  size: number;
  modifiedAt: number;
}

function scanConvertedSongs(rootDir: string): {
  files: DiscoveredSongFile[];
  packFiles: DiscoveredPackFile[];
} {
  const results: DiscoveredSongFile[] = [];
  const packFiles: DiscoveredPackFile[] = [];
  if (!fs.existsSync(rootDir)) {
    fs.mkdirSync(rootDir, { recursive: true });
    return { files: results, packFiles };
  }

  const walk = (dir: string, folderHint?: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        // Scan up to 2 levels deep; top-level folder name becomes the Theme Pack hint!
        walk(full, folderHint ?? entry.name);
      } else if (entry.isFile() && folderHint && entry.name.toLowerCase() === PACK_SETTINGS_FILE) {
        packFiles.push({ folder: folderHint, relPath: path.relative(rootDir, full).replace(/\\/g, '/') });
      } else if (entry.isFile() && SONG_EXTS.has(path.extname(entry.name).toLowerCase())) {
        const stat = fs.statSync(full);
        const relPath = path.relative(rootDir, full).replace(/\\/g, '/');
        results.push({
          name: entry.name,
          relPath,
          folder: folderHint,
          size: stat.size,
          modifiedAt: stat.mtimeMs,
        });
      }
    }
  };

  walk(rootDir);
  return { files: results.sort((a, b) => b.modifiedAt - a.modifiedAt), packFiles };
}

function convertedSongsSyncPlugin(): Plugin {
  const folderPath = path.resolve(__dirname, 'Converted Songs');

  return {
    name: 'keystrike-converted-songs-sync',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url || '';
        if (url === '/api/converted-songs' || url === '/api/converted-songs/') {
          try {
            const { files, packFiles } = scanConvertedSongs(folderPath);
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ files, packFiles }));
          } catch (err) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: String(err) }));
          }
          return;
        }

        if (url.startsWith('/api/converted-songs/')) {
          const rawRel = decodeURIComponent(url.slice('/api/converted-songs/'.length));
          const resolved = path.resolve(folderPath, rawRel);
          // Prevent any directory traversal outside Converted Songs
          if (
            !resolved.startsWith(folderPath + path.sep) ||
            !(
              SONG_EXTS.has(path.extname(resolved).toLowerCase()) ||
              path.basename(resolved).toLowerCase() === PACK_SETTINGS_FILE
            ) ||
            !fs.existsSync(resolved)
          ) {
            res.statusCode = 404;
            res.end('Not found');
            return;
          }
          res.setHeader('Content-Type', 'application/octet-stream');
          fs.createReadStream(resolved).pipe(res);
          return;
        }

        next();
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const useHttps = mode === 'https';
  return {
    base: './',
    plugins: useHttps
      ? [react(), basicSsl(), convertedSongsSyncPlugin()]
      : [react(), convertedSongsSyncPlugin()],
    server: {
      host: true,
      port: 5173,
    },
    preview: {
      host: true,
      port: 4173,
    },
  };
});
