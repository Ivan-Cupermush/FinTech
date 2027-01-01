import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Easing,
  Keyboard,
  Linking,
  Modal,
  NativeModules,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BookOpen,
  CalendarClock,
  ChartColumn,
  ChartNoAxesCombined,
  ListTodo,
  MessageCircle,
  NotebookPen,
  Plug,
  Settings,
  Target,
} from 'lucide-react-native';
import { useMotionAllowed } from './LinenHeader';
import { useTheme } from '../../theme/ThemeContext';
import { mix } from '../../theme/palettes';

const modules = [
  { path: 'goals', title: 'Цели', Icon: Target },
  { path: 'meetings', title: 'Совещания', Icon: CalendarClock },
  { path: 'summary', title: 'Отчёт', Icon: ChartNoAxesCombined },
  { path: 'integrations', title: 'Интеграции', Icon: Plug },
];
const icons: Record<string, typeof Target> = {
  TasksTab: ListTodo,
  NotesTab: NotebookPen,
  KpiTab: ChartColumn,
  ChatTab: MessageCircle,
  KnowledgeTab: BookOpen,
  SettingsTab: Settings,
};
const wrap = (index: number, len: number) => ((index % len) + len) % len;

// A destination is a constant, never a URL from chat, credentials or customer data.
async function openModule(path: string) {
  if (!modules.some((m) => m.path === path)) return;
  try {
    if (Platform.OS === 'android') await NativeModules.OffixShare.openFinTech(path);
    else await Linking.openURL('offix-preview:///' + path);
  } catch {
    Alert.alert('Offix Preview', 'Для этого раздела установите Offix Preview из того же комплекта. Вход в него отдельный.');
  }
}
export default function LinenDock({ state, navigation, descriptors }: BottomTabBarProps) {
  const { colors: c } = useTheme();
  const insets = useSafeAreaInsets();
  const animate = useMotionAllowed();
  const [keyboard, setKeyboard] = useState(false);
  const [all, setAll] = useState(false);
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const shift = useRef(new Animated.Value(0)).current;
  const sliding = useRef(false);
  const current = state.routes[state.index];
  const base = state.routes
    .filter((r) => r.name !== 'WelcomeTab')
    .map((route) => ({
      route,
      title: descriptors[route.key].options.title || route.name,
      Icon: icons[route.name] || ListTodo,
    }));
  const director = base.some((r) => r.route.name === 'SettingsTab');
  const pages: Array<(typeof base)[number] | (typeof modules)[number]> = [...base];
  if (director) {
    pages.splice(1, 0, modules[0]);
    pages.splice(5, 0, modules[1]);
    pages.splice(pages.length - 1, 0, modules[2]);
  }
  const count = pages.length,
    cell = width / 5;
  const selected = pages.findIndex((m) => 'route' in m && m.route.key === current.key);
  const key = current.key;
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboard(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  useLayoutEffect(() => {
    shift.stopAnimation();
    shift.setValue(0);
    sliding.current = false;
    setIndex(Math.max(0, selected));
    return () => shift.stopAnimation();
  }, [selected, count, key, cell, shift]);

  function select(m: (typeof pages)[number]) {
    if (sliding.current) return;
    setAll(false);
    if ('path' in m) {
      void openModule(m.path);
      return;
    }
    const e = navigation.emit({ type: 'tabPress', target: m.route.key, canPreventDefault: true });
    if (!e.defaultPrevented && m.route.key !== key) navigation.navigate(m.route.name, m.route.params);
    else if (m.route.key === key) setIndex(Math.max(0, selected));
  }
  function finish(delta: number) {
    if (!director) {
      if (delta) select(pages[wrap(Math.max(0, selected) + Math.sign(delta), count)]);
      return;
    }
    const done = () => {
      setIndex((i) => wrap(i + delta, count));
      shift.setValue(0);
      sliding.current = false;
    };
    if (!animate) {
      done();
      return;
    }
    sliding.current = true;
    Animated.timing(shift, { toValue: -delta * cell, duration: 185, useNativeDriver: true, easing: Easing.out(Easing.cubic) }).start(
      ({ finished }) => {
        if (finished) done();
      },
    );
  }
  const pan = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) => !sliding.current && Math.abs(g.dx) > 7 && Math.abs(g.dx) > Math.abs(g.dy),
    onPanResponderMove: (_, g) => {
      if (director) shift.setValue(Math.max(-2 * cell, Math.min(2 * cell, g.dx)));
    },
    onPanResponderRelease: (_, g) =>
      finish(Math.abs(g.dx) < 16 ? 0 : -Math.sign(g.dx) * Math.max(1, Math.min(2, Math.round(Math.abs(g.dx) / cell)))),
    onPanResponderTerminate: () => finish(0),
  });
  const button = (m: (typeof pages)[number], pos: number, grid = false) => {
    const on = 'route' in m && key === m.route.key;
    const Icon = m.Icon;
    const hidden = director && !grid && Math.abs(pos) > 2;
    return (
      <Pressable
        key={pos}
        accessibilityRole="tab"
        accessibilityState={{ selected: on }}
        accessibilityLabel={m.title}
        accessibilityHint={grid ? undefined : 'Удерживайте для всех разделов'}
        accessibilityElementsHidden={hidden}
        importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
        onPress={() => select(m)}
        onLongPress={
          grid
            ? undefined
            : () => {
                if ('route' in m) navigation.emit({ type: 'tabLongPress', target: m.route.key });
                setAll(true);
              }
        }
        style={({ pressed }) => ({
          width: grid ? '33.33%' : cell,
          alignItems: 'center',
          height: grid ? 78 : 60,
          justifyContent: 'center',
          opacity: pressed ? 0.68 : 1,
        })}
      >
        <View
          style={{
            alignItems: 'center',
            justifyContent: 'center',
            gap: 3,
            width: '98%',
            height: 56,
            borderRadius: 22,
            backgroundColor: on ? mix(c.accent, c.card, 0.87) : 'transparent',
          }}
        >
          <View
            style={{
              width: 32,
              height: 27,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 11,
              backgroundColor: on ? c.accent : 'transparent',
            }}
          >
            <Icon size={on ? 19 : 21} color={on ? c.onAccent : c.textSecondary} strokeWidth={on ? 2.2 : 1.75} />
          </View>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={{ color: on ? c.accent : c.textSecondary, fontWeight: on ? '700' : '500', fontSize: grid ? 13 : 11 }}
          >
            {m.title}
          </Text>
        </View>
      </Pressable>
    );
  };
  if (keyboard || (descriptors[key].options.tabBarStyle as { display?: string })?.display === 'none') return null;
  return (
    <View style={{ paddingBottom: Math.max(insets.bottom, 7), paddingTop: 4, paddingHorizontal: 10, backgroundColor: c.background }}>
      <View
        {...pan.panHandlers}
        style={{
          paddingVertical: 4,
          overflow: 'hidden',
          borderRadius: 29,
          backgroundColor: c.tabBar,
          borderWidth: 1,
          borderColor: c.border,
        }}
      >
        <View style={{ height: 60, overflow: 'hidden', marginHorizontal: 5 }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          {!!width &&
            (director ? (
              <Animated.View
                style={{ width: 9 * cell, marginLeft: -2 * cell, flexDirection: 'row', transform: [{ translateX: shift }] }}
              >
                {Array.from({ length: 9 }, (_, j) => button(pages[wrap(index + j - 4, count)], j - 4))}
              </Animated.View>
            ) : (
              <View style={{ flexDirection: 'row' }}>{pages.map((m, i) => button(m, i))}</View>
            ))}
        </View>
      </View>
      {director && (
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 3, marginTop: 3 }}>
          {pages.map((m, i) => (
            <View
              key={m.title}
              style={{ width: i === index ? 8 : 4, borderRadius: 2, height: 3, backgroundColor: i === index ? c.accent : c.border }}
            />
          ))}
        </View>
      )}
      <Modal visible={all} transparent animationType={animate ? 'fade' : 'none'} onRequestClose={() => setAll(false)}>
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: c.overlay }}>
          <Pressable accessibilityLabel="Закрыть" onPress={() => setAll(false)} style={{ flex: 1 }} />
          <ScrollView
            style={{ flexGrow: 0, maxHeight: '85%', backgroundColor: c.card, borderTopLeftRadius: 26, borderTopRightRadius: 26 }}
            contentContainerStyle={{ padding: 18, paddingBottom: 16 + insets.bottom }}
          >
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{base.map((m, i) => button(m, i, true))}</View>
            <Text style={{ color: c.textSecondary, fontSize: 14, fontWeight: '600', marginVertical: 10 }}>
              Offix Preview · отдельная учётная запись
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{modules.map((m, i) => button(m, i, true))}</View>
            <Pressable accessibilityRole="button" onPress={() => setAll(false)} style={{ alignItems: 'center', padding: 14 }}>
              <Text style={{ color: c.accent, fontWeight: '600' }}>Закрыть</Text>
            </Pressable>
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}
