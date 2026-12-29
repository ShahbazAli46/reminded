import { useColorScheme } from 'react-native';
import { lightColors, darkColors, typography, spacing, radius, shadows, fontFamily } from './tokens';
import { useAppStore } from '../store/useAppStore';

export function useTheme() {
  const colorScheme = useColorScheme();
  const themePreference = useAppStore((state) => state.themePreference);
  const isDark = themePreference === 'system' ? colorScheme === 'dark' : themePreference === 'dark';
  const colors = isDark ? darkColors : lightColors;

  return {
    isDark,
    themePreference,
    colors,
    typography,
    spacing,
    radius,
    shadows,
    fontFamily,
  };
}
