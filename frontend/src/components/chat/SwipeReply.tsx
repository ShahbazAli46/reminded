import React, { useRef } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../theme/useTheme';

export function SwipeReply({ children, onReply }: { children: React.ReactNode; onReply?: () => void }) {
  const { colors } = useTheme();
  const translateX = useRef(new Animated.Value(0)).current;
  const callback = useRef(onReply);
  callback.current = onReply;
  const reset = () => Animated.spring(translateX, { toValue: 0, useNativeDriver: true, speed: 28, bounciness: 0 }).start();
  const responder = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) =>
      !!callback.current && gesture.dx > 10 && gesture.dx > Math.abs(gesture.dy) * 1.4,
    onMoveShouldSetPanResponderCapture: (_, gesture) =>
      !!callback.current && gesture.dx > 10 && gesture.dx > Math.abs(gesture.dy) * 1.5,
    onPanResponderGrant: () => translateX.stopAnimation(),
    onPanResponderMove: (_, gesture) => translateX.setValue(Math.max(0, Math.min(68, gesture.dx))),
    onPanResponderRelease: (_, gesture) => {
      if (gesture.dx >= 40 && gesture.dx > Math.abs(gesture.dy) * 1.2) callback.current?.();
      reset();
    },
    onPanResponderTerminate: reset,
    onPanResponderTerminationRequest: () => false,
  })).current;
  return <View style={styles.container}>
    {!!onReply && <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[styles.indicator, { backgroundColor: colors.primaryLight, opacity: translateX.interpolate({ inputRange: [0, 16, 40], outputRange: [0, 0.35, 1], extrapolate: 'clamp' }) }]}>
      <Ionicons name="arrow-undo" size={18} color={colors.primary} />
    </Animated.View>}
    <Animated.View {...responder.panHandlers} style={{ transform: [{ translateX }] }}>{children}</Animated.View>
  </View>;
}

const styles = StyleSheet.create({
  container: { width: '100%' },
  indicator: { position: 'absolute', left: 8, top: 16, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
