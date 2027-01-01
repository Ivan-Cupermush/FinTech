const { withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

// ViewDefinitionBuilder creates GLView by reflection. It extends TextureView,
// so the default ExpoView keep rule does not cover its constructor.
const keepGL = `-keep class expo.modules.gl.GLView {
    public <init>(android.content.Context, expo.modules.kotlin.AppContext);
}`;

module.exports = (config) =>
  withDangerousMod(config, [
    'android',
    async (mod) => {
      const rules = path.join(mod.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
      const current = await fs.readFile(rules, 'utf8');
      if (!current.replace(/\r\n/g, '\n').includes(keepGL)) {
        await fs.appendFile(rules, '\n' + keepGL + '\n');
      }
      return mod;
    },
  ]);
