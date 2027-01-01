const { withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

// ViewDefinitionBuilder creates GLView by reflection. It extends TextureView,
// so the default ExpoView keep rule does not cover its constructor.
// EXGLJniApi.cpp calls GetMethodID(context, "flush", "()V"). Renaming this
// method aborts the process in JNI before React can handle the exception.
const keepGL = [
  `-keep class expo.modules.gl.GLView {
    public <init>(android.content.Context, expo.modules.kotlin.AppContext);
}`,
  `-keep class expo.modules.gl.GLContext {
    public void flush();
}`,
];

module.exports = (config) =>
  withDangerousMod(config, [
    'android',
    async (mod) => {
      const rules = path.join(mod.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
      const current = await fs.readFile(rules, 'utf8');
      const missing = keepGL.filter((rule) => !current.replace(/\r\n/g, '\n').includes(rule));
      if (missing.length) {
        await fs.appendFile(rules, '\n' + missing.join('\n') + '\n');
      }
      return mod;
    },
  ]);
