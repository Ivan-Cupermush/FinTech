import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Animated, Easing, TouchableOpacity, type TouchableOpacityProps } from 'react-native';

// One OS listener for all controls. Until the preference resolves, stay still.
const listeners = new Set<() => void>();
let enabled = false;
let version = 0;
let subscription: ReturnType<typeof AccessibilityInfo.addEventListener> | undefined;
function changed(reduced: boolean) {
  version++;
  enabled = !reduced;
  listeners.forEach((fn) => fn());
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  if (listeners.size === 1) {
    const current = ++version;
    subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', changed);
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (current === version) changed(value);
      })
      .catch(() => {});
  }
  return () => {
    listeners.delete(fn);
    if (!listeners.size) {
      subscription?.remove();
      version++;
      enabled = false;
    }
  };
}
export function useMotionAllowed() {
  return useSyncExternalStore(
    subscribe,
    () => enabled,
    () => false,
  );
}

const Touch = Animated.createAnimatedComponent(TouchableOpacity);
export function LinenTouch({ children, style, onPressIn, onPressOut, ...props }: TouchableOpacityProps) {
  const scale = useRef(new Animated.Value(1)).current;
  const motion = useMotionAllowed();
  useEffect(() => {
    if (!motion || props.disabled) scale.setValue(1);
    return () => scale.stopAnimation();
  }, [motion, scale, props.disabled]);
  return (
    <Touch
      {...props}
      style={[style, motion && { transform: [{ scale }] }]}
      onPressIn={(event) => {
        onPressIn?.(event);
        if (motion)
          Animated.timing(scale, {
            toValue: 0.977,
            duration: 90,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
            isInteraction: false,
          }).start();
      }}
      onPressOut={(event) => {
        onPressOut?.(event);
        if (motion)
          Animated.spring(scale, {
            toValue: 1,
            stiffness: 400,
            damping: 27,
            mass: 0.7,
            useNativeDriver: true,
            isInteraction: false,
          }).start();
      }}
    >
      {children}
    </Touch>
  );
}
