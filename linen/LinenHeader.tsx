import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, StyleSheet, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../../theme/ThemeContext';
import { mix } from '../../theme/palettes';

export function useMotionAllowed() {
  const [allowed, set] = useState(false);
  useEffect(() => {
    let live = true;
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => {
      live = false;
      set(!v);
    });
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (live) set(!v);
      })
      .catch(() => {});
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return allowed;
}

// Два слоя света движутся поверх непрозрачной основы. Текст остаётся на месте.
function Sky({ run }: { run: boolean }) {
  const { colors, paletteId, isDark } = useTheme();
  const id = 'linen' + useId().replace(/\W/g, '');
  const a = useRef(new Animated.Value(0)).current;
  const b = useRef(new Animated.Value(0)).current;
  const tone = colors.accent;
  const green = paletteId === 'emerald' && !isDark;
  const start = green ? '#11734C' : mix(tone, '#071D1C', isDark ? 0.62 : 0.4);
  const end = green ? '#062F29' : mix(tone, '#071519', 0.86);
  const glow = green ? '#36C9AA' : mix(tone, '#79F4D6', 0.4);
  useEffect(() => {
    if (!run) return;
    function drift(value: Animated.Value, ms: number) {
      const go = (toValue: number) =>
        Animated.timing(value, {
          toValue,
          duration: ms,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
          isInteraction: false,
        });
      const cycle = Animated.loop(Animated.sequence([go(1), go(0)]), { resetBeforeIteration: false });
      cycle.start();
      return cycle;
    }
    const first = drift(a, 8100),
      second = drift(b, 12700);
    return () => {
      first.stop();
      second.stop();
    };
  }, [a, b, run]);
  const slide = (v: Animated.Value, x: number, y: number) => v.interpolate({ inputRange: [0, 1], outputRange: [x, y] });
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessible={false}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0%" y1="0%" x2="22%" y2="100%">
            <Stop offset="0" stopColor={start} />
            <Stop offset="1" stopColor={end} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={'url(#' + id + ')'} />
      </Svg>
      {[a, b].map((v, i) => {
        const key = id + i,
          color = i ? mix(tone, '#92FFD2', 0.36) : glow;
        return (
          <Animated.View
            key={key}
            style={{
              position: 'absolute',
              left: '-25%',
              right: '-25%',
              top: '-55%',
              bottom: '-55%',
              opacity: slide(v, i ? 0.13 : 0.68, i ? 0.36 : 0.41),
              transform: [{ translateX: slide(v, i ? -60 : 16, i ? 64 : -92) }, { translateY: slide(v, i ? 4 : -16, i ? -42 : 22) }],
            }}
          >
            <Svg width="100%" height="100%">
              <Defs>
                <RadialGradient id={key} cx={i ? '26%' : '80%'} cy={i ? '76%' : '23%'} rx="48%" ry="47%">
                  <Stop offset="0" stopColor={color} />
                  <Stop offset=".54" stopColor={color} stopOpacity=".33" />
                  <Stop offset="1" stopColor={color} stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Rect width="100%" height="100%" fill={'url(#' + key + ')'} />
            </Svg>
          </Animated.View>
        );
      })}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(1,28,25,0.12)' }]} />
    </View>
  );
}

let lastTabHeight = 0;
export function LinenHeader({ children, tab = false }: React.PropsWithChildren<{ tab?: boolean }>) {
  const focus = useIsFocused();
  const motion = useMotionAllowed();
  const [active, setActive] = useState(AppState.currentState === 'active');
  const [height, setHeight] = useState(0);
  const size = useRef(new Animated.Value(tab ? lastTabHeight : 0)).current;
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => sub.remove();
  }, []);
  useLayoutEffect(() => {
    if (!tab || !height || !focus) return;
    const previous = lastTabHeight;
    lastTabHeight = height;
    if (!previous || !motion || previous === height) {
      size.setValue(height);
      return;
    }
    size.setValue(previous);
    const transition = Animated.timing(size, {
      toValue: height,
      duration: 275,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
      isInteraction: false,
    });
    transition.start();
    return () => transition.stop();
  }, [height, tab, focus, motion, size]);
  return (
    <Animated.View style={[styles.shell, tab && focus && motion && height > 0 ? { height: size } : null]}>
      <Sky run={focus && motion && active} />
      <View
        style={{ flexShrink: 0 }}
        onLayout={(e) => {
          const measured = e.nativeEvent.layout.height;
          if (!height && !lastTabHeight) size.setValue(measured);
          setHeight(measured);
        }}
      >
        {children}
      </View>
    </Animated.View>
  );
}
const styles = StyleSheet.create({
  shell: {
    marginHorizontal: 10,
    marginTop: 5,
    marginBottom: 10,
    borderRadius: 25,
    overflow: 'hidden',
    backgroundColor: '#093E32',
    flexShrink: 0,
  },
});
export const linen = StyleSheet.create({
  row: {
    backgroundColor: 'transparent',
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    marginVertical: 0,
    marginHorizontal: 0,
    borderBottomWidth: 0,
    minHeight: 60,
  },
  title: { fontWeight: '900', color: '#FFFFFF', fontSize: 26, lineHeight: 31, letterSpacing: -0.55 },
  text: { color: '#FFFFFF', fontSize: 17, lineHeight: 22, letterSpacing: 0, flexShrink: 1 },
  subtitle: { color: '#E6F7F1', fontSize: 13, lineHeight: 18 },
  icon: {
    backgroundColor: 'rgba(0,20,20,.26)',
    borderRadius: 20,
    height: 38,
    width: 38,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 0,
    borderWidth: 0,
    shadowOpacity: 0,
  },
  chip: { backgroundColor: 'rgba(255,255,255,.14)' },
  selected: { backgroundColor: '#DDF8EB' },
  chipText: { color: '#FFFFFF' },
  selectedText: { color: '#073E2D' },
});
