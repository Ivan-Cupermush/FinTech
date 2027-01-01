import { Animated, AppState, Easing, useColorScheme, View } from 'react-native';
import { useEffect, useId, useRef, useState } from 'react';
import { useIsFocused } from 'expo-router';
import { useReduceMotion } from './Hero';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { heroColors } from '../../lib/fx';

/** Неподвижная относительно контента подложка. Двигаем одну текстуру на UI-потоке. */
export function LivingLight() {
  const focused = useIsFocused();
  const reduce = useReduceMotion();
  const [active, setActive] = useState(AppState.currentState === 'active');
  const phase = useRef(new Animated.Value(0)).current;
  const dark = useColorScheme() === 'dark';
  const id = 'orbit' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setActive(s === 'active'));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (reduce || !focused || !active) return;
    const swing = (toValue: number) => Animated.timing(phase, {
      toValue, duration: 14500, easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false,
    });
    const drift = Animated.loop(Animated.sequence([swing(1), swing(0)]));
    drift.start();
    return () => drift.stop();
  }, [active, focused, phase, reduce]);
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: '22%', bottom: 0, left: 0, right: 0, overflow: 'hidden' }}>
      <Animated.View style={{ position: 'absolute', left: -90, right: -90, top: -50, bottom: -50, opacity: dark ? 0.1 : 0.04,
        transform: [
          { translateX: phase.interpolate({ inputRange: [0, 1], outputRange: [-58, 58] }) },
          { translateY: phase.interpolate({ inputRange: [0, 1], outputRange: [36, -36] }) },
        ] }}>
        <Svg width="100%" height="100%">
          <Defs>
            <RadialGradient id={id} cx="76%" cy="74%" rx="62%" ry="47%">
              <Stop offset="0" stopColor="#196843" />
              <Stop offset="0.57" stopColor="#40aa94" stopOpacity={0.55} />
              <Stop offset="1" stopColor="#89be9c" stopOpacity={0} />
            </RadialGradient>
            <RadialGradient id={id + 'a'} cx="12%" cy="80%" rx="61%" ry="65%">
              <Stop offset="0" stopColor="#71a78c" />
              <Stop offset="1" stopColor="#93b3a5" stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={'url(#' + id + ')'} />
          <Rect width="100%" height="100%" fill={'url(#' + id + 'a)'} />
        </Svg>
      </Animated.View>
    </View>
  );
}

/**
 * Мягкое свечение фирменных цветов в шапке экрана: даёт глубину и то,
 * что стеклу есть что преломлять, не мешая читать.
 * `offset` — высота системной шапки над экраном: свечение начинается в ней
 * (см. HeaderGlow) и продолжается в теле без шва на границе.
 */
export function AmbientGlow({ height = 360, offset = 0 }: { height?: number; offset?: number }) {
  // Свой id на каждый экземпляр: в вебе одинаковые id в скрытой вкладке ломают градиент.
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const dark = useColorScheme() === 'dark';
  const [blue, , violet] = heroColors('tasks');
  const k = dark ? 0.16 : 0.075;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: -offset, left: 0, right: 0, height }}>
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id={`g1${uid}`} cx="12%" cy="0%" rx="75%" ry="70%">
            <Stop offset="0" stopColor={blue} stopOpacity={k} />
            <Stop offset="1" stopColor={blue} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id={`g2${uid}`} cx="95%" cy="10%" rx="60%" ry="55%">
            <Stop offset="0" stopColor={violet} stopOpacity={k * 0.9} />
            <Stop offset="1" stopColor={violet} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#g1${uid})`} />
        <Rect width="100%" height="100%" fill={`url(#g2${uid})`} />
      </Svg>
    </View>
  );
}

/** Фон системной шапки экрана: верх того же свечения, тело экрана продолжает его ниже. */
export function HeaderGlow({ bg }: { bg: string }) {
  return (
    <View style={{ flex: 1, backgroundColor: bg, overflow: 'hidden' }}>
      <AmbientGlow />
    </View>
  );
}
