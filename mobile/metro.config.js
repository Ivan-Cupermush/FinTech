// Общее ядро @offix/core лежит вне приложения: подключаем его исходники напрямую.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const core = path.resolve(__dirname, '../packages/core');

config.watchFolders = [core];
config.resolver.extraNodeModules = { '@offix/core': path.join(core, 'src') };
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];

// The three.cjs wrapper calls Node's process.emitWarning at module load.
// Use the same ESM build for Fiber and our scene on Hermes.
const resolve = config.resolver.resolveRequest;
const three = path.resolve(path.dirname(require.resolve('three')), 'three.module.js');
config.resolver.resolveRequest = (ctx, name, platform) => {
  if (name === 'three') return { type: 'sourceFile', filePath: three };
  return (resolve ?? ctx.resolveRequest)(ctx, name, platform);
};

module.exports = config;
