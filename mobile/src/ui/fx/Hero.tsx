import { useMotionAllowed } from '../LinenMotion';
import { useIsFocused } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { AppState, View, type StyleProp, type ViewStyle } from 'react-native';
import type { HeroVariant } from '../../lib/fx';
import { GradientBackdrop } from './GradientBackdrop';
import HeroScene from './HeroScene';
import { OnColor } from './OnColor';

export function useReduceMotion(): boolean {
  return !useMotionAllowed();
}

/**
 * Шапка с живым градиентом (и 3D-знаком, если mark). Сначала статичный градиент,
 * поверх — GL-сцена. Анимация идёт, только пока экран на виду и человек
 * не просил уменьшить движение: вкладки в фоне не тратят батарею.
 * Дети получают палитру для цветного фона (белый текст, светлые линии).
 */
export function Hero({ children, style, mark = true, variant = 'hero' }: { children?: ReactNode; style?: StyleProp<ViewStyle>; mark?: boolean; variant?: HeroVariant }) {
  const reduceMotion = useReduceMotion();
  const focused = useIsFocused();
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => sub.remove();
  }, []);
  return (
    <View style={[{ borderRadius: 25, overflow: 'hidden', backgroundColor: '#072D24' }, style]}>
      <GradientBackdrop variant={variant} />
      {focused && active && <HeroScene animate={!reduceMotion} mark={mark} variant={variant} />}
      <OnColor>{children}</OnColor>
    </View>
  );
}
