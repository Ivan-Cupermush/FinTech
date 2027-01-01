// Metro 0.84 passes a path for ordinary files but a Buffer for zip files.
// Patched image-size v2 only accepts bytes. Adapt the call in the isolated
// build tree, just as Metro already does for zip assets.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const project = process.argv[2];
const file = join(project, 'node_modules/metro/src/Assets.js');
const oldCall = '(0, _imageSize.default)(isImageInput)';
const newCall = "(0, _imageSize.default)(typeof isImageInput === 'string' ? _fs.default.readFileSync(isImageInput) : isImageInput)";
const original = readFileSync(file, 'utf8');
if (original.includes(oldCall)) writeFileSync(file, original.replace(oldCall, newCall));
else if (!original.includes(newCall)) throw Error('Review Metro asset adapter before upgrading');
