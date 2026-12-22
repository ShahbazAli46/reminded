import React, { useRef, useState } from 'react';
import {
  Animated, Image, Modal, View, TouchableOpacity, Text, StyleSheet, SafeAreaView,
  Platform, StatusBar, requireNativeComponent, type ViewProps, type GestureResponderEvent,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../store/useAppStore';
import { typography, spacing } from '../theme/tokens';
import { FIT, trackPhotoTouches, type Size, type PhotoTransform } from '../utils/photoZoom';

const AndroidPhotoZoom = Platform.OS === 'android'
  ? requireNativeComponent<ViewProps & { imageAspect: number }>('ReminddPhotoZoom')
  : null;

function ZoomablePhoto({ uri }: { uri: string }) {
  const [aspect, setAspect] = useState(0);
  const [failed, setFailed] = useState(false);
  if (!AndroidPhotoZoom) return <ResponderPhoto uri={uri} />;
  if (failed) return <View style={styles.empty}><Text style={styles.title}>Photo unavailable</Text></View>;

  return (
    <AndroidPhotoZoom style={styles.viewport} imageAspect={aspect}>
      <Image source={{ uri }} style={styles.image} resizeMode="contain" accessibilityLabel="Full size photo"
        onLoad={({ nativeEvent: { source } }) => { if (source.height) setAspect(source.width / source.height); }}
        onError={() => setFailed(true)} />
    </AndroidPhotoZoom>
  );
}

function ResponderPhoto({ uri }: { uri: string }) {
  const view = useRef<Size>({ width: 0, height: 0 });
  const photo = useRef<Size>({ width: 0, height: 0 });
  const current = useRef(FIT);
  const gesture = useRef<ReturnType<typeof trackPhotoTouches>['gesture']>(null);
  const [offset] = useState(() => new Animated.ValueXY());
  const [zoom] = useState(() => new Animated.Value(1));
  const [failed, setFailed] = useState(false);

  const apply = (next: PhotoTransform) => {
    current.current = next;
    offset.setValue({ x: next.x, y: next.y });
    zoom.setValue(next.scale);
  };

  const track = ({ nativeEvent: { touches } }: GestureResponderEvent) => {
    const next = trackPhotoTouches(view.current, photo.current, current.current, gesture.current, touches);
    gesture.current = next.gesture;
    if (next.transform !== current.current) apply(next.transform);
  };

  if (failed) return <View style={styles.empty}><Text style={styles.title}>Photo unavailable</Text></View>;

  return (
    <View style={styles.viewport}
      onLayout={({ nativeEvent: { layout } }) => {
        view.current = layout;
        gesture.current = null;
        apply(FIT);
      }}
      onStartShouldSetResponder={() => true}
      onResponderGrant={track} onResponderStart={track} onResponderMove={track} onResponderEnd={track}
      onResponderRelease={() => { gesture.current = null; }}
      onResponderTerminate={() => { gesture.current = null; }}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, {
        transform: [{ translateX: offset.x }, { translateY: offset.y }, { scale: zoom }],
      }]}>
        <Image source={{ uri }} style={styles.image} resizeMode="contain" accessibilityLabel="Full size photo"
          onLoad={({ nativeEvent }) => { photo.current = nativeEvent.source; }}
          onError={() => setFailed(true)} />
      </Animated.View>
    </View>
  );
}

export const ImageViewerModal: React.FC = () => {
  const { showImageViewer, activeImageUri, closeImageViewer } = useAppStore();
  return (
    <Modal visible={showImageViewer} animationType="fade" onRequestClose={closeImageViewer} statusBarTranslucent>
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title}>Photo</Text>
          <TouchableOpacity onPress={closeImageViewer} style={styles.button} accessibilityRole="button" accessibilityLabel="Close">
            <Ionicons name="close" size={26} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
        {showImageViewer && activeImageUri ? <ZoomablePhoto uri={activeImageUri} /> :
          <View style={styles.empty}><Text style={styles.title}>Photo unavailable</Text></View>}
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000000' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingLeft: spacing.lg, paddingRight: spacing.sm,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + spacing.xs : spacing.xs,
  },
  title: { ...typography.bodyBold, color: '#FFFFFF' },
  viewport: { flex: 1, overflow: 'hidden' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  image: { width: '100%', height: '100%' },
  button: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
