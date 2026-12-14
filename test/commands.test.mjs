// A slash command that runs a shell line (!`…`) is refused in the default permission mode unless its
// frontmatter allows that line, so a fresh install could not print its own board.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../commands/', import.meta.url);

test('every command that runs a script pre-approves that script and nothing wider', () => {
  let checked = 0;
  for (const name of readdirSync(dir)) {
    const text = readFileSync(new URL(name, dir), 'utf8');
    for (const [, script] of text.matchAll(/^!`node "([^"]+)"/gm)) {
      const front = text.split('---')[1];
      assert.ok(front.includes(`\nallowed-tools: Bash(node "${script}":*)\n`), `${name} does not allow ${script}`);
      checked++;
    }
  }
  assert.equal(checked, 2);
});
