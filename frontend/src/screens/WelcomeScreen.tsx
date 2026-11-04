import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, AppState, Easing, LayoutChangeEvent, NativeScrollEvent,
  NativeSyntheticEvent, Platform, SafeAreaView, ScrollView, StatusBar, StyleSheet,
  Text, TouchableOpacity, useWindowDimensions, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/useTheme';
import { useAppStore } from '../store/useAppStore';
import { WelcomeIllustration } from '../components/onboarding/WelcomeIllustration';

const SLIDES = [
  { title: 'Reminders, together.', description: 'For the little things you do\nfor each other.' },
  { title: 'A nudge at the right time.', description: "Set the time.\nWe'll take care of the reminder." },
  { title: 'Less chasing. More doing.', description: "See when it's done.\nLeave the follow-up behind." },
];
const PAGES = [2, 0, 1, 2, 0];
const SLIDE_DURATION = 7000;

export const WelcomeScreen: React.FC = () => {
  const { colors, isDark } = useTheme();
  const palette = colors.welcome;
  const navigateTo = useAppStore((state) => state.navigateTo);
  const visible = useAppStore((state) => state.currentScreen === 'Welcome');
  const { height } = useWindowDimensions();
  const compact = height < 740;
  const small = height < 620;
  const illustrationScale = small ? .68 : compact ? .82 : 1;
  const pageHeight = 220 * illustrationScale + (small ? 12 : 16) + 60 + 8 + 44;
  const [pageWidth, setPageWidth] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [cycle, setCycle] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [settling, setSettling] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState !== 'background' && AppState.currentState !== 'inactive');
  const scrollRef = useRef<ScrollView>(null);
  const progress = useRef(new Animated.Value(0)).current;
  const still = useRef(new Animated.Value(0)).current;
  const indexRef = useRef(0);
  const offsetRef = useRef(0);
  const settlingRef = useRef(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const advanceRef = useRef<() => void>(() => {});

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then((value) => { if (mounted) setReducedMotion(value); }).catch(() => {});
    const motionSubscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReducedMotion);
    const stateSubscription = AppState.addEventListener('change', (state) => setAppActive(state === 'active'));
    return () => {
      mounted = false;
      motionSubscription.remove();
      stateSubscription.remove();
      if (settleTimer.current) clearTimeout(settleTimer.current);
      if (dragTimer.current) clearTimeout(dragTimer.current);
    };
  }, []);

  const settlePosition = useCallback((position: number) => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
    if (dragTimer.current) clearTimeout(dragTimer.current);
    const bounded = Math.max(0, Math.min(PAGES.length - 1, position));
    const index = PAGES[bounded];
    indexRef.current = index;
    setActiveIndex(index);
    settlingRef.current = false;
    setSettling(false);
    setDragging(false);
    if (bounded === 0 || bounded === PAGES.length - 1) {
      offsetRef.current = (index + 1) * pageWidth;
      scrollRef.current?.scrollTo({ x: offsetRef.current, animated: false });
    }
    setCycle((value) => value + 1);
  }, [pageWidth]);

  const moveToPosition = useCallback((position: number) => {
    if (!pageWidth) return;
    if (settleTimer.current) clearTimeout(settleTimer.current);
    if (dragTimer.current) clearTimeout(dragTimer.current);
    const bounded = Math.max(0, Math.min(PAGES.length - 1, position));
    progress.stopAnimation();
    indexRef.current = PAGES[bounded];
    setActiveIndex(PAGES[bounded]);
    settlingRef.current = true;
    setSettling(true);
    scrollRef.current?.scrollTo({ x: bounded * pageWidth, animated: !reducedMotion });
    // Some platforms omit momentum-end for programmatic scrolling or a short drag.
    settleTimer.current = setTimeout(() => settlePosition(bounded), reducedMotion ? 0 : 700);
  }, [pageWidth, progress, reducedMotion, settlePosition]);

  const goToSlide = useCallback((nextIndex: number, direction = 0) => {
    if (settlingRef.current) return;
    const next = (nextIndex + SLIDES.length) % SLIDES.length;
    let position = next + 1;
    if (direction > 0 && indexRef.current === SLIDES.length - 1 && next === 0) position = PAGES.length - 1;
    if (direction < 0 && indexRef.current === 0 && next === SLIDES.length - 1) position = 0;
    moveToPosition(position);
  }, [moveToPosition]);
  advanceRef.current = () => goToSlide(indexRef.current + 1, 1);

  useEffect(() => {
    if (!pageWidth) return;
    const frame = requestAnimationFrame(() => {
      if (settleTimer.current) clearTimeout(settleTimer.current);
      if (dragTimer.current) clearTimeout(dragTimer.current);
      offsetRef.current = (indexRef.current + 1) * pageWidth;
      scrollRef.current?.scrollTo({ x: offsetRef.current, animated: false });
      settlingRef.current = false;
      setSettling(false);
      setDragging(false);
      setCycle((value) => value + 1);
    });
    return () => cancelAnimationFrame(frame);
  }, [pageWidth]);

  useEffect(() => {
    progress.setValue(0);
    if (!visible || !appActive || dragging || settling || !pageWidth) return;
    if (reducedMotion) {
      progress.setValue(1);
      const timer = setTimeout(() => advanceRef.current(), SLIDE_DURATION);
      return () => clearTimeout(timer);
    }
    const animation = Animated.timing(progress, {
      toValue: 1, duration: SLIDE_DURATION, easing: Easing.linear, useNativeDriver: true, isInteraction: false,
    });
    animation.start(({ finished }) => { if (finished) advanceRef.current(); });
    return () => animation.stop();
  }, [activeIndex, cycle, visible, appActive, dragging, settling, pageWidth, reducedMotion, progress]);

  const onLayout = (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    if (width > 0) setPageWidth(width);
  };
  const onScrollEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (pageWidth) settlePosition(Math.round(event.nativeEvent.contentOffset.x / pageWidth));
  };
  const canAnimate = visible && appActive && !dragging && !settling;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: palette.background }]}>
      <View style={[styles.header, small && styles.headerSmall]}>
        <View style={styles.brandMark} accessible={false}>
          <Ionicons name="notifications" size={29} color={palette.accent} />
          <Ionicons name="checkmark" size={12} color={palette.background} style={styles.brandCheck} />
        </View>
        <Text style={[styles.brandName, { color: palette.accent }]}>Reminded</Text>
      </View>

      <View style={[styles.welcome, compact && styles.welcomeCompact]} onLayout={onLayout}
        accessibilityActions={[{ name: 'increment', label: 'Next walkthrough slide' }, { name: 'decrement', label: 'Previous walkthrough slide' }]}
        onAccessibilityAction={(event) => {
          const direction = event.nativeEvent.actionName === 'increment' ? 1 : -1;
          goToSlide(indexRef.current + direction, direction);
        }}>
        {pageWidth > 0 && <ScrollView ref={scrollRef} horizontal pagingEnabled bounces={false}
          style={[styles.carousel, { height: pageHeight }]}
          showsHorizontalScrollIndicator={false} scrollEnabled={!settling}
          contentOffset={{ x: pageWidth, y: 0 }} scrollEventThrottle={16}
          onScroll={(event) => { offsetRef.current = event.nativeEvent.contentOffset.x; }}
          onScrollBeginDrag={() => {
            progress.stopAnimation();
            if (dragTimer.current) clearTimeout(dragTimer.current);
            setDragging(true);
          }}
          onMomentumScrollBegin={() => { if (dragTimer.current) clearTimeout(dragTimer.current); }}
          onMomentumScrollEnd={onScrollEnd}
          onScrollEndDrag={() => {
            if (dragTimer.current) clearTimeout(dragTimer.current);
            dragTimer.current = setTimeout(() => moveToPosition(Math.round(offsetRef.current / pageWidth)), 180);
          }}>
          {PAGES.map((index, position) => {
            const copy = position === 0 || position === PAGES.length - 1;
            const active = index === activeIndex;
            return <View key={position} style={[styles.slide, { width: pageWidth }]} accessible={!copy && active}
              accessibilityLabel={`${index + 1} of 3. ${SLIDES[index].title} ${SLIDES[index].description.replace(/\n/g, ' ')}`}
              accessibilityElementsHidden={copy || !active} importantForAccessibility={copy || !active ? 'no-hide-descendants' : 'yes'}>
              <WelcomeIllustration index={index} progress={active && canAnimate ? progress : still} reducedMotion={reducedMotion} scale={illustrationScale} />
              <View style={[styles.headingBox, { marginTop: small ? 12 : 16 }]}><Text style={[styles.heading, { color: colors.textPrimary }]}>{SLIDES[index].title}</Text></View>
              <Text style={[styles.description, { color: palette.muted }]}>{SLIDES[index].description}</Text>
            </View>;
          })}
        </ScrollView>}
        <View style={[styles.pagination, compact && styles.paginationCompact]}>
          {SLIDES.map((slide, index) => <TouchableOpacity key={slide.title}
            onPress={() => goToSlide(index)} activeOpacity={.8} disabled={settling} style={styles.dotButton}
            accessibilityRole="button" accessibilityLabel={`Show slide ${index + 1}: ${slide.title}`}
            accessibilityState={{ selected: index === activeIndex, disabled: settling }}>
            <View style={[styles.dotTrack, { width: index === activeIndex ? 26 : 6, backgroundColor: index === activeIndex ? palette.progress : palette.border }]}>
              {index === activeIndex && <Animated.View style={[styles.dotFill, { backgroundColor: palette.progressFill, transform: [
                { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [-13, 0] }) },
                { scaleX: progress },
              ] }]} />}
            </View>
          </TouchableOpacity>)}
        </View>
      </View>

      <View style={[styles.auth, small && styles.authSmall]}>
        <TouchableOpacity onPress={() => navigateTo('PhoneEntry')} activeOpacity={.8} accessibilityRole="button"
          accessibilityLabel="Continue with phone number" style={[styles.provider, { backgroundColor: palette.accent, borderColor: palette.accent }]}>
          <Ionicons name="call-outline" size={20} color={isDark ? palette.background : colors.primaryTextOnDark} />
          <Text style={[styles.providerText, { color: isDark ? palette.background : colors.primaryTextOnDark }]}>Continue with phone</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 0 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 26, paddingTop: 18, paddingBottom: 12, minHeight: 62 },
  headerSmall: { paddingTop: 12, paddingBottom: 8, minHeight: 52 },
  brandMark: { position: 'relative', width: 29, height: 32, justifyContent: 'center' },
  brandCheck: { position: 'absolute', top: 9, left: 9 },
  brandName: { fontSize: 19, lineHeight: 25, fontFamily: 'Roboto_500Medium', letterSpacing: -.5 },
  welcome: { flex: 1, minHeight: 0, justifyContent: 'center', paddingVertical: 20 },
  welcomeCompact: { paddingVertical: 8 },
  carousel: { flexGrow: 0, flexShrink: 0 },
  slide: { alignItems: 'center', justifyContent: 'flex-start', paddingHorizontal: 26 },
  headingBox: { minHeight: 60, justifyContent: 'center' },
  heading: { fontFamily: 'Roboto_500Medium', fontSize: 22, lineHeight: 30, letterSpacing: -.55, textAlign: 'center' },
  description: { fontFamily: 'Roboto_400Regular', fontSize: 14, lineHeight: 22, textAlign: 'center', marginTop: 8, minHeight: 44 },
  pagination: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 12 },
  paginationCompact: { marginTop: 6 },
  dotButton: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  dotTrack: { height: 6, borderRadius: 4, overflow: 'hidden' },
  dotFill: { width: 26, height: 6 },
  auth: { paddingTop: 12, paddingHorizontal: 26, paddingBottom: 24, flexShrink: 0 },
  authSmall: { paddingTop: 8, paddingBottom: 16 },
  provider: { minHeight: 50, paddingHorizontal: 18, paddingVertical: 13, borderWidth: 1, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  providerText: { fontFamily: 'Roboto_500Medium', fontSize: 14, lineHeight: 20, flexShrink: 1 },
});
