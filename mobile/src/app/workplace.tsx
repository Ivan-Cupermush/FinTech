import { startActivityAsync } from 'expo-intent-launcher';
import { useState } from 'react';
import { ActivityIndicator, Linking, Platform, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import WebView from 'react-native-webview';
import { isWorkplaceUrl, LEGACY_ORIGIN } from '../lib/client';
import { Button, Text } from '../ui/primitives';

// Отдельная сессия действующего кабинета. Без JS-моста, токена v1 и общих cookies.
export default function Workplace() {
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const openApp = async () => {
    try {
      await startActivityAsync('android.intent.action.MAIN', {
        packageName: 'com.mesnation',
        className: 'com.mesnation.MainActivity',
      });
    } catch {
      setUnavailable(true);
    }
  };

  return (
    <SafeAreaView edges={['bottom']} style={{ flex: 1 }}>
      {Platform.OS === 'android' && (
        <View style={{ padding: 8 }}>
          {unavailable
            ? <Text variant="small">Приложение mesNation недоступно. Войдите в кабинет ниже.</Text>
            : <Button title="Открыть установленный mesNation" variant="secondary" onPress={openApp} />}
        </View>
      )}
      {Platform.OS === 'web' ? (
        <Button title="Открыть offixcrm.ru" onPress={() => Linking.openURL(LEGACY_ORIGIN)} />
      ) : (
        <WebView
          key={attempt}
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
          renderLoading={() => <ActivityIndicator style={{ flex: 1 }} />}
          renderError={() => (
            <View style={{ padding: 20, gap: 12 }}>
              <Text>Не удалось открыть кабинет mesNation.</Text>
              <Button title="Повторить" onPress={() => setAttempt((n) => n + 1)} />
            </View>
          )}
        />
      )}
    </SafeAreaView>
  );
}
