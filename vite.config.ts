import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';

const SONG_EXTS = new Set(['.mid', '.midi', '.musicxml', '.xml', '.mxl']);

interface DiscoveredSongFile {
  name: string;
  relPath: string;
  folder?: string;
  size: number;
  modifiedAt: number;
}

function scanConvertedSongs(rootDir: string): DiscoveredSongFile[] {
  const results: DiscoveredSongFile[] = [];
  if (!fs.existsSync(rootDir)) {
    fs.mkdirSync(rootDir, { recursive: true });
    return results;
  }

  const walk = (dir: string, folderHint?: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        // Scan up to 2 levels deep; top-level folder name becomes the Theme Pack hint!
        walk(full, folderHint ?? entry.name);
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
  return results.sort((a, b) => b.modifiedAt - a.modifiedAt);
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
            const files = scanConvertedSongs(folderPath);
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ files }));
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
            !SONG_EXTS.has(path.extname(resolved).toLowerCase()) ||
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
