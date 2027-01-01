// Compare the executable entry points of each original screen with the generated client.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const [, , source, project] = process.argv;
const ts = createRequire(join(project, 'package.json'))('typescript');
const git = (...args) => execFileSync('git', ['-C', source, ...args], { encoding: 'utf8' });
const files = git('ls-tree', '-r', '--name-only', 'HEAD', 'mobile/src/screens', 'mobile/App.tsx')
  .trim()
  .split(/\r?\n/)
  .filter((f) => f.endsWith('.tsx'));
if (!files.length) throw Error('Empty screen tree');

function actions(source) {
  const file = ts.createSourceFile('screen.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const items = new Map();
  function visit(n) {
    if (
      (ts.isJsxAttribute(n) && /^(on[A-Z]|name$|component$|disabled$)/.test(n.name.getText())) ||
      (ts.isCallExpression(n) && /^(api|navigation|navigationRef)\./.test(n.expression.getText()))
    ) {
      const key = n.getText().replace(/\s+/g, ' ');
      items.set(key, (items.get(key) || 0) + 1);
    }
    ts.forEachChild(n, visit);
  }
  visit(file);
  return items;
}

let checked = 0;
for (const path of files) {
  const original = actions(git('show', 'HEAD:' + path));
  const result = actions(readFileSync(join(project, path.slice('mobile/'.length)), 'utf8'));
  for (const [action, count] of original) {
    if ((result.get(action) ?? 0) < count) {
      console.error(path, action.slice(0, 160));
      process.exitCode = 1;
    }
    checked += count;
  }
}
console.log(files.length, 'files,', checked, 'bindings and calls compared');
