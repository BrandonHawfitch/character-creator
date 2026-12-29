import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import preact from '@preact/preset-vite';
import { defineConfig, type Plugin } from 'vite';

/** Leaves a note in dist/ about which version it is, for the About panel and for reporting problems. */
function buildNote(): Plugin {
  let page = '';
  return {
    name: 'build-note',
    apply: 'build',
    writeBundle(_, files) {
      page = Object.keys(files).sort().join();
    },
    closeBundle() {
      const git = (...args: string[]) =>
        execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      let build: string;
      try {
        // a plus says that something was changed since that commit
        build = git('rev-parse', '--short=7', 'HEAD') + (git('status', '--porcelain') ? '+' : '');
      } catch {
        // without git, as in a container: file names change with what is in them
        build = createHash('sha256').update(page).digest('hex').slice(0, 7);
      }
      const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
      const made = new Date().toISOString().slice(0, 10);
      fs.writeFileSync('dist/build.json', JSON.stringify({ version, build, made }));
    },
  };
}
export default defineConfig({
  root: 'web',
  plugins: [preact(), buildNote()],
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 1100 },
  server: {
    port: 5173,
    fs: { allow: ['..'] },
    proxy: { '/api': 'http://localhost:8080', '/helper': 'http://localhost:8080' },
  },
  test: { root: '.', include: ['tests/**/*.test.ts'] },
} as import('vite').UserConfig);
