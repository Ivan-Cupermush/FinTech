import * as Haptics from 'expo-haptics';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { useLayoutEffect, useRef, useState } from 'react';
import { Animated, Modal, PanResponder, Platform, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TAB_BAR_GAP, TAB_BAR_HEIGHT } from '../../lib/fx';
import { useMe } from '../../lib/queries';
import { fixedTabs } from '../../lib/linen';
import { tabSlots } from '../../lib/modules';
import { MAX_STEPS, swipeSteps, wrap } from '../../lib/orbit';
import { font, usePalette } from '../../lib/theme';
import { Button, Text } from '../primitives';
import { Glass } from './Glass';
import { useReduceMotion } from './Hero';
import { OrbitIcon } from './OrbitIcon';

const labels: Record<string, string> = { journal: 'Заметки', library: 'Знания', settings: 'Профиль' };

export function GlassTabBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const reduce = useReduceMotion();
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const [menu, setMenu] = useState(false);
  const shift = useRef(new Animated.Value(0)).current;
  const moving = useRef(false);
  const slots = tabSlots(state.routes.map((r) => {
    const o = descriptors[r.key]?.options as { href?: unknown; hidden?: boolean } | undefined;
    return o?.hidden === true || o?.href === null;
  }), state.index);
  const routes = slots.visible.map((i) => state.routes[i]!);
  const center = Math.max(slots.at, 0);
  const half = width >= 325 * Math.max(fontScale, 1) ? 2 : 1;
  const orbit = useMe().data?.role === 'owner' && routes.length > 5;
  const fixed = fixedTabs(routes.length, slots.at);
  const cell = width / (orbit ? half * 2 + 1 : Math.max(fixed.length, 1));
  const reach = half + MAX_STEPS;
  const signature = routes.map((r) => r.key).join('|');

  // До следующего кадра переносим начало координат на новую активную вкладку.
  useLayoutEffect(() => {
    moving.current = false;
    shift.setValue(0);
    return () => shift.stopAnimation();
  }, [signature, slots.at, cell, shift]);

  function select(index: number) {
    const tab = routes[index];
    if (!tab) return;
    const event = emitter.emit({ type: 'tabPress', target: tab.key, canPreventDefault: true });
    if (event.defaultPrevented || index === slots.at) {
      shift.setValue(0);
      moving.current = false;
      return;
    }
    if (Platform.OS !== 'web' && !reduce) void Haptics.selectionAsync().catch(() => undefined);
    navigateToTab(tab.key);
  }

  function settle(by: number) {
    moving.current = true;
    const finish = () => {
      if (by || slots.at < 0) select(wrap(center + by, routes.length));
      else moving.current = false;
    };
    if (reduce) { shift.setValue(0); finish(); return; }
    Animated.timing(shift, { toValue: -cell * by, duration: 165, useNativeDriver: true })
      .start(({ finished }) => { if (finished) finish(); });
  }

  const pan = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) => orbit && !moving.current && Math.abs(g.dx) > 7 && Math.abs(g.dx) > Math.abs(g.dy),
    onPanResponderMove: (_, { dx }) => shift.setValue(Math.max(-cell * MAX_STEPS, Math.min(cell * MAX_STEPS, dx))),
    onPanResponderRelease: (_, g) => settle(swipeSteps(g.dx, g.vx, cell)),
    onPanResponderTerminate: () => settle(0),
  });

  function item(index: number, offset: number, grid = false) {
    const route = routes[index]!;
    const options = descriptors[route.key]!.options;
    const badge = options.tabBarBadge;
    const focused = index === slots.at && (!orbit || grid || offset === 0);
    const label = labels[route.name] ?? options.title ?? route.name;
    const hidden = orbit && !grid && Math.abs(offset) > half;
    const scale = grid || reduce || !orbit ? 1 : shift.interpolate({
      inputRange: [(-offset - 1) * cell, -offset * cell, (1 - offset) * cell],
      outputRange: [0.84, 1.1, 0.84], extrapolate: 'clamp',
    });
    return (
      <Pressable key={grid ? route.key : offset}
        accessibilityRole="tab" accessibilityState={{ selected: focused }}
        accessibilityLabel={badge ? label + ', новых ' + badge : label}
        accessibilityHint={grid ? undefined : 'Удерживайте, чтобы показать все разделы'}
        accessibilityElementsHidden={hidden} importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
        aria-hidden={hidden} focusable={!hidden}
        onLongPress={() => {
          emitter.emit({ type: 'tabLongPress', target: route.key });
          setMenu(true);
        }}
        onPress={() => {
          if (moving.current) return;
          if (grid || !orbit || !offset) { setMenu(false); select(index); }
          else settle(offset);
        }}
        style={{ width: grid ? '33.33%' : cell, alignItems: 'center', justifyContent: 'center', gap: 1, height: grid ? 88 : TAB_BAR_HEIGHT }}>
        <Animated.View style={{ transform: [{ scale }] }}>
          <OrbitIcon name={route.name} size={grid ? 46 : 35} />
          {!!badge && (
            <View style={{ position: 'absolute', top: -1, right: -7, minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 9, backgroundColor: p.bad, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontSize: 10.5, fontFamily: font.bold }}>{String(badge)}</Text>
            </View>
          )}
        </Animated.View>
        <Text numberOfLines={1} adjustsFontSizeToFit style={{ maxWidth: '98%', fontSize: grid ? 13 : 11, lineHeight: 15, color: focused ? p.accent : p.ink2, fontFamily: focused ? font.bold : font.medium }}>{label}</Text>
      </Pressable>
    );
  }

  if (!routes.length) return null;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 12, right: 12, bottom: Math.max(insets.bottom, 8) + TAB_BAR_GAP - 4, maxWidth: 530, marginHorizontal: 'auto' }}>
      <Glass tone="surface" radius={32} interactive style={{ shadowColor: '#0b0b0f', shadowOpacity: 0.16, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 12 }}>
        <View {...pan.panHandlers} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          style={{ height: TAB_BAR_HEIGHT, overflow: 'hidden', borderRadius: 32 }} accessibilityRole="tablist">
          {width > 0 && !orbit && <View style={{ flexDirection:'row' }}>
            {fixed.map(i => <View key={routes[i]!.key} style={{ borderRadius:25, backgroundColor:i===slots.at ? p.accentSoft : 'transparent' }}>{item(i,i)}</View>)}
          </View>}
          {width > 0 && orbit && <>
            {slots.at >= 0 && <View pointerEvents="none" style={{ position: 'absolute', top: 3, bottom: 3, left: half * cell, width: cell, borderRadius: 25, borderWidth: 1, borderColor: p.line, backgroundColor: p.accentSoft }} />}
            <Animated.View style={{ flexDirection: 'row', position: 'absolute', left: -cell * MAX_STEPS, width: cell * (2 * reach + 1), transform: [{ translateX: shift }] }}>
              {Array.from({ length: 2 * reach + 1 }, (_, i) => item(wrap(center + i - reach, routes.length), i - reach))}
            </Animated.View>
          </>}
        </View>
      </Glass>
      <Modal transparent visible={menu} animationType={reduce ? 'none' : 'fade'} onRequestClose={() => setMenu(false)}>
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(5,9,24,0.5)' }}>
          <Pressable style={{ flex: 1 }} onPress={() => setMenu(false)} accessibilityLabel="Закрыть" />
          <ScrollView style={{ flexGrow: 0, maxHeight: '85%', backgroundColor: p.bg, borderTopLeftRadius: 30, borderTopRightRadius: 30 }}
            contentContainerStyle={{ padding: 18, paddingBottom: 16 + insets.bottom, gap: 12 }}>
            <Text variant="h2">Все разделы</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{routes.map((_, i) => item(i, 0, true))}</View>
            <Button title="Закрыть" variant="secondary" onPress={() => setMenu(false)} />
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}
