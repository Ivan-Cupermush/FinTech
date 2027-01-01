// Produce an isolated build tree. Never build in or edit a customer's checkout.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = 'f3e9fdf5e3f7c42d6f2c9e524762b4d64b617cd5';
const here = fileURLToPath(new URL('.', import.meta.url));
if (!process.argv[2]) throw Error('Usage: node linen/prepare.mjs <path to mesNation>');
const git = (...args) => execFileSync('git', ['-C', resolve(process.argv[2]), ...args], { encoding: 'utf8' });
if (git('rev-parse', 'HEAD').trim() !== base) throw Error('Expected mesNation ' + base);
const cwd = mkdtempSync(join(tmpdir(), 'offix-linen-'));
const project = join(cwd, 'mobile');
const archive = join(cwd, 'base.tar');
git(
  'archive',
  '--output=' + archive,
  '--format=tar',
  base,
  'mobile',
  ':(exclude)mobile/android/app/*.jks',
  ':(exclude)mobile/android/app/*.keystore',
  ':(exclude)mobile/android/app/google-services.json',
  ':(exclude)mobile/android/gradle.properties',
);
execFileSync('tar', ['-xf', archive], { cwd });
unlinkSync(archive);
execFileSync('git', ['apply', '--no-index', join(here, 'mobile.patch'), join(here, 'versions.patch')], { cwd });
const ui = join(project, 'src/components/ui');
for (const name of ['LinenHeader.tsx', 'LinenDock.tsx']) copyFileSync(join(here, name), join(ui, name));
const shared = join(here, '../mobile/src');
copyFileSync(join(shared, 'ui/LinenMotion.tsx'), join(ui, 'LinenMotion.tsx'));
copyFileSync(join(shared, 'lib/deadline.ts'), join(ui, 'deadlineParts.ts'));
writeFileSync(
  join(ui, 'Deadline.tsx'),
  readFileSync(join(shared, 'ui/Deadline.tsx'), 'utf8').replace('../lib/deadline', './deadlineParts'),
);

const props = git('show', base + ':mobile/android/gradle.properties')
  .split(/\r?\n/)
  .filter((s) => /^(org\.gradle\.|android\.|reactNativeArchitectures=|newArchEnabled=|hermesEnabled=|edgeToEdgeEnabled=)/.test(s));
writeFileSync(join(project, 'android/gradle.properties'), props.join('\n') + '\n');
const gradle = join(project, 'android/app/build.gradle');
const config = readFileSync(gradle, 'utf8')
  .replace('applicationId "com.mesnation"', 'applicationId "ru.offix.linen"')
  .replace(/    signingConfigs \{[\s\S]*?    buildTypes \{/, '    buildTypes {')
  .replace('signingConfig signingConfigs.release', 'signingConfig signingConfigs.debug');
if (
  !config.includes('applicationId "ru.offix.linen"') ||
  config.includes('MYAPP_UPLOAD') ||
  config.includes('signingConfigs.release')
)
  throw Error('Unexpected Android signing configuration');
writeFileSync(gradle, config);
const strings = join(project, 'android/app/src/main/res/values/strings.xml');
writeFileSync(strings, readFileSync(strings, 'utf8').replace('name="app_name">Offix<', 'name="app_name">Offix Лён<'));
console.log(project);
