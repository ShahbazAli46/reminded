import React from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../theme/useTheme';

interface Props {
  index: number;
  progress: Animated.Value;
  reducedMotion: boolean;
  scale: number;
}

const RING_DOTS = Array.from({ length: 56 }, (_, i) => {
  const angle = (i / 56) * Math.PI * 2;
  return { left: 140 + Math.cos(angle) * 91 - 0.75, top: 100 + Math.sin(angle) * 91 - 0.75 };
});

function curvePoint(t: number, points: number[][]) {
  const weights = [(1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t ** 2, t ** 3];
  return {
    left: weights.reduce((sum, weight, i) => sum + weight * points[i][0], 0) - 1,
    top: weights.reduce((sum, weight, i) => sum + weight * points[i][1], 0) - 1,
  };
}

const CONNECTION_DOTS = [
  ...Array.from({ length: 13 }, (_, i) => curvePoint(i / 13, [[48, 150], [82, 150], [83, 100], [140, 100]])),
  ...Array.from({ length: 13 }, (_, i) => curvePoint(i / 12, [[140, 100], [197, 100], [207, 64], [234, 64]])),
];

export const WelcomeIllustration: React.FC<Props> = ({ index, progress, reducedMotion, scale }) => {
  const { colors } = useTheme();
  const palette = colors.welcome;
  const haloScale = reducedMotion ? 1 : progress.interpolate({ inputRange: [0, .26, .43, .53, .68, 1], outputRange: [.96, .96, 1.06, 1.06, .96, .96] });
  const haloOpacity = reducedMotion ? .5 : progress.interpolate({ inputRange: [0, .26, .43, .53, .68, 1], outputRange: [.45, .45, .7, .7, .45, .45] });
  const bellRotation = reducedMotion ? '0deg' : progress.interpolate({ inputRange: [0, .37, .41, .45, .49, .53, .57, 1], outputRange: ['0deg', '0deg', '9deg', '-7deg', '9deg', '-7deg', '0deg', '0deg'] });
  const arrivalOpacity = reducedMotion ? 1 : progress.interpolate({ inputRange: [0, .76, .83, .94, 1], outputRange: [0, 0, 1, 1, 0] });
  const arrivalScale = reducedMotion ? 1 : progress.interpolate({ inputRange: [0, .76, .83, .94, 1], outputRange: [.7, .7, 1, 1, .7] });
  const doneOpacity = reducedMotion ? 1 : progress.interpolate({ inputRange: [0, .12, .42, .94, 1], outputRange: [0, 0, 1, 1, 0] });
  const clockRotation = reducedMotion ? '120deg' : progress.interpolate({ inputRange: [0, .08, .76, 1], outputRange: ['0deg', '0deg', '120deg', '120deg'] });

  return (
    <View style={{ width: 280, height: 220 * scale }} pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <View style={[styles.artwork, { transform: [{ translateY: -110 * (1 - scale) }, { scale }] }]}>
        {RING_DOTS.map((position, i) => <View key={`ring-${i}`} style={[styles.ringDot, position, { backgroundColor: palette.border }]} />)}
        {index !== 1 && CONNECTION_DOTS.map((position, i) => <View key={`path-${i}`} style={[styles.pathDot, position, { backgroundColor: palette.border }]} />)}
        <View style={[styles.quietDot, { left: 70, top: 45, backgroundColor: palette.accent }]} />
        <View style={[styles.quietDot, { left: 214, top: 162, backgroundColor: palette.accent }]} />
        <Animated.View style={[styles.halo, { backgroundColor: index === 2 ? palette.successTint : palette.tint, opacity: haloOpacity, transform: [{ scale: haloScale }] }]} />

        {index === 0 && !reducedMotion && <Animated.View style={[styles.signal, {
          backgroundColor: palette.accent, borderColor: palette.tint,
          opacity: progress.interpolate({ inputRange: [0, .08, .14, .35, .4, .54, .58, .77, .82, 1], outputRange: [0, 0, 1, 1, 0, 0, 1, 1, 0, 0] }),
          transform: [
            { translateX: progress.interpolate({ inputRange: [0, .14, .35, .4, .54, .58, .77, 1], outputRange: [48, 48, 100, 140, 140, 179, 234, 234] }) },
            { translateY: progress.interpolate({ inputRange: [0, .14, .35, .4, .54, .58, .77, 1], outputRange: [150, 150, 109, 100, 100, 91, 64, 64] }) },
          ],
        }]} />}

        {index === 1 && <Animated.View style={[styles.clockOrbit, {
          borderColor: palette.border, borderTopColor: palette.accent, opacity: .55,
          transform: [{ rotate: reducedMotion ? '90deg' : progress.interpolate({ inputRange: [0, 1], outputRange: ['-90deg', '180deg'] }) }],
        }]} />}

        <View style={[styles.person, styles.sender, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          <Ionicons name={index === 1 ? 'sunny-outline' : 'person-outline'} size={19} color={palette.muted} />
        </View>
        <View style={[styles.core, index === 2 && styles.roundCore, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          {index === 0 && <Animated.View style={{ transform: [{ rotate: bellRotation }] }}><Ionicons name="notifications-outline" size={30} color={palette.accent} /></Animated.View>}
          {index === 1 && <View style={[styles.clockFace, { borderColor: palette.accent }]}>
            {[0, 90, 180, 270].map((angle) => <View key={angle} style={[styles.clockLayer, { transform: [{ rotate: `${angle}deg` }] }]}><View style={[styles.clockTick, { backgroundColor: palette.accent }]} /></View>)}
            <Animated.View style={[styles.clockLayer, { transform: [{ rotate: clockRotation }] }]}><View style={[styles.minuteHand, { backgroundColor: palette.accent }]} /></Animated.View>
            <View style={[styles.clockLayer, { transform: [{ rotate: '125deg' }] }]}><View style={[styles.hourHand, { backgroundColor: palette.accent }]} /></View>
            <View style={[styles.clockCenter, { backgroundColor: palette.accent }]} />
          </View>}
          {index === 2 && <Animated.View style={{ opacity: doneOpacity, transform: [{ scale: reducedMotion ? 1 : progress.interpolate({ inputRange: [0, .12, .42, 1], outputRange: [.7, .7, 1, 1] }) }] }}><Ionicons name="checkmark" size={34} color={palette.success} /></Animated.View>}
        </View>
        <View style={[styles.person, styles.recipient, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          <Animated.View style={{ transform: [{ rotate: index === 1 ? bellRotation : '0deg' }] }}><Ionicons name={index === 1 ? 'notifications-outline' : 'person-outline'} size={19} color={palette.accent} /></Animated.View>
          {index !== 1 && <Animated.View style={[styles.arrival, { backgroundColor: palette.success, borderColor: palette.background, opacity: arrivalOpacity, transform: [{ scale: arrivalScale }] }]}>
            <Ionicons name="checkmark" size={10} color={palette.background} />
          </Animated.View>}
        </View>
        {index === 2 && [
          { left: 78, top: 49, angle: '-45deg' }, { left: 137, top: 28, angle: '90deg' },
          { left: 192, top: 50, angle: '45deg' }, { left: 94, top: 160, angle: '-55deg' },
        ].map((spark, i) => <Animated.View key={`spark-${i}`} style={[styles.spark, {
          left: spark.left, top: spark.top, backgroundColor: palette.success,
          opacity: reducedMotion ? .45 : progress.interpolate({ inputRange: [0, .35, .47, .68, .9, 1], outputRange: [0, 0, .6, .6, 0, 0] }),
          transform: [{ rotate: spark.angle }],
        }]} />)}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  artwork: { width: 280, height: 220 },
  ringDot: { position: 'absolute', width: 1.5, height: 1.5, borderRadius: 1, opacity: .55 },
  pathDot: { position: 'absolute', width: 2, height: 2, borderRadius: 1 },
  quietDot: { position: 'absolute', width: 4, height: 4, borderRadius: 2, opacity: .2 },
  halo: { position: 'absolute', left: 74, top: 34, width: 132, height: 132, borderRadius: 66 },
  core: { position: 'absolute', left: 106, top: 66, width: 68, height: 68, borderRadius: 24, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  roundCore: { borderRadius: 34 },
  person: { position: 'absolute', width: 42, height: 42, borderRadius: 21, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  sender: { left: 27, top: 129 },
  recipient: { right: 25, top: 43 },
  arrival: { position: 'absolute', right: -3, bottom: -3, width: 17, height: 17, borderRadius: 9, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  signal: { position: 'absolute', left: -7, top: -7, width: 14, height: 14, borderWidth: 4, borderRadius: 7 },
  clockOrbit: { position: 'absolute', top: 30, left: 70, width: 140, height: 140, borderRadius: 70, borderWidth: 1 },
  clockFace: { width: 39, height: 39, borderRadius: 20, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  clockLayer: { ...StyleSheet.absoluteFillObject },
  clockTick: { position: 'absolute', top: 2, left: 17, width: 1.5, height: 3, borderRadius: 1 },
  minuteHand: { position: 'absolute', top: 7, left: 17, width: 1.5, height: 11, borderRadius: 1 },
  hourHand: { position: 'absolute', top: 10, left: 17, width: 1.5, height: 8, borderRadius: 1 },
  clockCenter: { width: 3, height: 3, borderRadius: 2 },
  spark: { position: 'absolute', width: 6, height: 1.5, borderRadius: 1 },
});
