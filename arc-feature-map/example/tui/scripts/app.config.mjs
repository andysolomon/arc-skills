// What is particular to Jot. app starts and stops it; tui, beside this file, presses its keys and reads its screen.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const tui = fileURLToPath(new URL('./tui', import.meta.url));

export default {
  // One process: a tmux server of this instance's own, at a fixed size, with Jot in it.
  // Jot keeps its notes in the instance's work folder, so every instance starts empty and app file can read them.
  processes: ({ dir, home }) => [
    { name: 'tui', command: [tui, 'serve', '--size', '80x24', '--', 'bin/jot'], env: { HOME: home, JOT_FILE: join(dir, 'work', 'notes.json') } },
  ],
  // Is Jot on the screen? Read-only. app already checks that the process is the one it started.
  doctor() {
    const r = spawnSync(tui, ['expect', '--shows', 'Jot:', '--timeout', '0'], { encoding: 'utf8' });
    return r.status === 0 ? [] : [`the terminal does not show Jot: ${(r.stderr || r.stdout).trim().split('\n')[0]}`];
  },
};
