import { startActivityAsync } from 'expo-intent-launcher';
import { WifiOff } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Linking, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import WebView from 'react-native-webview';
import { isWorkplaceUrl, LEGACY_ORIGIN } from '../lib/client';
import { usePalette } from '../lib/theme';
import { Button, Text } from '../ui/primitives';

// Отдельная сессия действующего кабинета. Без JS-моста, токена v1 и общих cookies.
export default function Workplace() {
  const [unavailable, setUnavailable] = useState(false);
  const p = usePalette();
  const [failed, setFailed] = useState(false);
  const [linenMissing, setLinenMissing] = useState(false);
  const openApp = async (linen: boolean) => {
    try {
      await startActivityAsync('android.intent.action.MAIN', {
        packageName: linen ? 'ru.offix.linen' : 'com.mesnation',
        className: 'com.mesnation.MainActivity',
      });
    } catch {
      if (linen) setLinenMissing(true);
      else setUnavailable(true);
    }
  };

  return (
    <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: p.bg }}>
      {Platform.OS === 'android' && (
        <View style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 8 }}>
          {linenMissing ? (
            <Text variant="small">Offix Лён не установлен.</Text>
          ) : (
            <Button title="Открыть Offix Лён" variant="accent" onPress={() => openApp(true)} />
          )}
          {unavailable ? (
            <Text variant="small">Приложение mesNation недоступно. Войдите в кабинет ниже.</Text>
          ) : (
            <Button title="Открыть установленный mesNation" variant="secondary" onPress={() => openApp(false)} />
          )}
        </View>
      )}
      {Platform.OS === 'web' ? (
        <Button title="Открыть offixcrm.ru" onPress={() => Linking.openURL(LEGACY_ORIGIN)} />
      ) : failed ? (
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 22 }}>
          <View style={{ padding: 22, gap: 12, borderRadius: 24, backgroundColor: p.surface, alignItems: 'center' }}>
            <View style={{ borderRadius: 18, backgroundColor: p.accentSoft, padding: 14 }}>
              <WifiOff size={26} color={p.accent} />
            </View>
            <Text variant="h2" accessibilityRole="header" style={{ textAlign: 'center' }}>
              Кабинет недоступен
            </Text>
            <Text tone="muted" style={{ textAlign: 'center' }} accessibilityLiveRegion="polite">
              Не удалось открыть offixcrm.ru. Проверьте подключение к интернету или рабочей сети.
            </Text>
            <Button title="Повторить" style={{ alignSelf: 'stretch', marginTop: 6 }} onPress={() => setFailed(false)} />
          </View>
        </ScrollView>
      ) : (
        <WebView
          source={{ uri: LEGACY_ORIGIN + '/' }}
          incognito
          domStorageEnabled={false}
          cacheEnabled={false}
          sharedCookiesEnabled={false}
          thirdPartyCookiesEnabled={false}
          allowFileAccess={false}
          allowFileAccessFromFileURLs={false}
          allowUniversalAccessFromFileURLs={false}
          mixedContentMode="never"
          javaScriptCanOpenWindowsAutomatically={false}
          onOpenWindow={(): void => {}}
          // Проверяем все переходы сами, включая нестандартные схемы.
          originWhitelist={['*']}
          onShouldStartLoadWithRequest={({ url }) => isWorkplaceUrl(url)}
          startInLoadingState
          onError={() => setFailed(true)}
          renderLoading={() => (
            <View style={[StyleSheet.absoluteFill, { justifyContent: 'center', backgroundColor: p.bg }]}>
              <ActivityIndicator accessibilityLabel="Загрузка кабинета" color={p.accent} />
            </View>
          )}
        />
      )}
    </SafeAreaView>
  );
}
