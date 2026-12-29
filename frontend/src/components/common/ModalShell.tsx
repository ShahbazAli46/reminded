import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { radius, shadows } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';

interface ModalShellProps {
  visible: boolean;
  onClose: () => void;
  onDismiss?: () => void;
  children: React.ReactNode;
  variant?: 'bottomSheet' | 'center';
  contentStyle?: ViewStyle;
}

const FALLBACK_SHEET_OFFSET = Math.min(Dimensions.get('window').height * 0.65, 520);

export const ModalShell: React.FC<ModalShellProps> = ({
  visible,
  onClose,
  onDismiss,
  children,
  variant = 'bottomSheet',
  contentStyle,
}) => {
  const { colors, isDark } = useTheme();
  const [mounted, setMounted] = useState(visible);

  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const sheetProgress = useRef(new Animated.Value(0)).current; // 0 = hidden, 1 = shown
  const sheetHeightRef = useRef(FALLBACK_SHEET_OFFSET);
  const animRef = useRef<Animated.CompositeAnimation | null>(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    animRef.current?.stop();

    if (visible) {
      setMounted(true);
      backdropOpacity.setValue(0);
      sheetProgress.setValue(0);

      const enter = Animated.parallel([
        Animated.timing(backdropOpacity, {
          toValue: 1,
          duration: 240,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(sheetProgress, {
          toValue: 1,
          duration: variant === 'bottomSheet' ? 300 : 220,
          easing:
            variant === 'bottomSheet'
              ? Easing.bezier(0.22, 1, 0.36, 1)
              : Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]);
      animRef.current = enter;
      enter.start();
    } else if (mounted) {
      const exit = Animated.parallel([
        Animated.timing(backdropOpacity, {
          toValue: 0,
          duration: 180,
          easing: Easing.in(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(sheetProgress, {
          toValue: 0,
          duration: variant === 'bottomSheet' ? 200 : 160,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
      ]);
      animRef.current = exit;
      exit.start(({ finished }) => {
        if (finished) {
          setMounted(false);
          onDismissRef.current?.();
        }
      });
    }

    return () => {
      animRef.current?.stop();
    };
  }, [visible, variant]);

  if (!mounted) return null;

  const backdropColor = isDark ? 'rgba(0, 0, 0, 0.54)' : 'rgba(0, 0, 0, 0.42)';

  const contentAnimatedStyle =
    variant === 'bottomSheet'
      ? {
          transform: [
            {
              translateY: sheetProgress.interpolate({
                inputRange: [0, 1],
                outputRange: [sheetHeightRef.current, 0],
              }),
            },
          ],
        }
      : {
          opacity: sheetProgress,
          transform: [
            {
              scale: sheetProgress.interpolate({
                inputRange: [0, 1],
                outputRange: [0.95, 1],
              }),
            },
          ],
        };

  return (
    <Modal
      visible={mounted}
      transparent
      statusBarTranslucent
      animationType="none"
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.root,
          variant === 'center' ? styles.rootCenter : styles.rootBottom,
        ]}
      >
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: backdropColor, opacity: backdropOpacity },
          ]}
        >
          <Pressable
            accessible={false}
            style={StyleSheet.absoluteFill}
            onPress={onClose}
          />
        </Animated.View>

        <Animated.View
          onLayout={(event) => {
            const h = event.nativeEvent.layout.height;
            if (h > 0) sheetHeightRef.current = h + 24;
          }}
          style={[
            variant === 'bottomSheet' ? styles.bottomSheet : styles.centerModal,
            { backgroundColor: colors.bgSurface },
            contentStyle,
            contentAnimatedStyle,
          ]}
        >
          {variant === 'bottomSheet' && (
            <View style={[styles.handle, { backgroundColor: colors.borderStrong }]} />
          )}
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  rootBottom: {
    justifyContent: 'flex-end',
  },
  rootCenter: {
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  bottomSheet: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: 20,
    paddingBottom: 32,
    paddingTop: 12,
    ...shadows.modal,
  },
  centerModal: {
    borderRadius: radius.xl,
    padding: 20,
    ...shadows.modal,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 16,
    opacity: 0.7,
  },
});
