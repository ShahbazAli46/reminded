// Design System Color Tokens from files/Design_System.md

export const lightColors = {
  // Brand & Primary
  primary: '#0F766E',
  outgoing: '#B452EA',
  primaryDark: '#115E59',
  primaryLight: '#CCFBF1',
  primaryTint: '#99F6E4',
  primaryPressed: '#0D625C',
  primaryDisabled: '#8CCFC7',
  primaryTextOnDark: '#FFFFFF',

  welcome: {
    background: '#F7F8FA', surface: '#FFFFFF', accent: '#0F766E', tint: '#CCFBF1',
    border: '#E5E5EC', muted: '#626271', success: '#297952', successTint: '#E9F5EE',
    progress: '#438BE8', progressFill: '#1E57AC', appleBackground: '#191B1E', appleText: '#FFFFFF',
  },

  // Backgrounds & Surfaces
  bgScreen: '#F7F8FA',
  bgSurface: '#FFFFFF',
  bgCard: '#FFFFFF',
  bgCardSubtle: '#F8FAFC',
  bgSearch: '#F2F2F5',
  bgInput: '#FFFFFF',
  bgSubtle: '#F0F3F6',
  bgHover: '#F4F7F9',

  // Borders & Dividers
  borderLight: '#F0F3F6',
  borderDefault: '#E5E5EC',
  borderStrong: '#CBD5E1',
  borderFocused: '#0F766E',
  borderError: '#D14B4B',

  // Text
  textPrimary: '#191923',
  textSecondary: '#626271',
  textMuted: '#9CA3AF',
  textLink: '#0F766E',
  textError: '#D14B4B',

  // Navigation & Bottom Bar
  bottomBarBg: '#F0FDFA',
  bottomBarBorder: '#CCFBF1',
  tabActive: '#0F766E',
  tabActiveBg: '#CCFBF1',
  tabInactive: '#626271',
  unreadBadge: '#0F766E',

  // Priority Tags (Light Mode)
  priority: {
    High: { bg: '#FEE2E2', text: '#B91C1C', dot: '#D14B4B', border: '#FECACA' },
    Medium: { bg: '#FEF3C7', text: '#B45309', dot: '#E0A93D', border: '#FDE68A' },
    Low: { bg: '#E7F8F0', text: '#15803D', dot: '#3A9E6B', border: '#C0EFE0' },
  },

  // Status Badges (Light Mode - distinct from priority to prevent double-yellow clash)
  status: {
    Upcoming: { bg: '#CCFBF1', text: '#115E59', dot: '#0F766E', border: '#99F6E4' },
    Pending: { bg: '#F1F5F9', text: '#475569', dot: '#D97706', border: '#E2E8F0' },
    DonePending: { bg: '#E7F8F0', text: '#116530', dot: '#2E9E6B', border: '#B4F3AC' },
    Completed: { bg: '#EBFBF0', text: '#1B873F', dot: '#2E9E6B', border: '#C5F4D3' },
    Cancelled: { bg: '#F0F3F6', text: '#626271', dot: '#9CA3AF', border: '#E5E5EC' },
    AwaitingAcceptance: { bg: '#F1F5F9', text: '#475569', dot: '#D97706', border: '#E2E8F0' },
    Declined: { bg: '#FEE2E2', text: '#D14B4B', dot: '#D14B4B', border: '#FECACA' },
  },

  // Read Receipts
  ticks: {
    read: '#0F766E',
    delivered: '#9CA3AF',
    sent: '#9CA3AF',
  },

  // Banners
  banner: {
    info: { bg: '#CCFBF1', text: '#115E59', link: '#0F766E' },
    warning: { bg: '#FFFBEB', text: '#B45309', link: '#E0A93D' },
  },

  // OTP Error
  otpError: {
    bg: '#FEF2F2',
    border: '#D14B4B',
    text: '#B91C1C',
  },
} as const;

export const darkColors = {
  // Brand & Primary
  primary: '#5EEAD4',
  outgoing: '#DC91FF',
  primaryDark: '#99F6E4',
  primaryLight: '#134E4A',
  primaryTint: '#115E59',
  primaryPressed: '#2DD4BF',
  primaryDisabled: '#1F6D65',
  primaryTextOnDark: '#042F2E',

  welcome: {
    background: '#121B27', surface: '#1B2736', accent: '#5EEAD4', tint: '#134E4A',
    border: '#304054', muted: '#A0AFC2', success: '#86CEA6', successTint: '#243E35',
    progress: '#57A8FF', progressFill: '#C2E2FF', appleBackground: '#F1F5F9', appleText: '#151B25',
  },

  // Backgrounds & Surfaces (OLED Dark)
  bgScreen: '#12121B',
  bgSurface: '#1D1D2B',
  bgCard: '#1D1D2B',
  bgCardSubtle: '#1F2A3A',
  bgSearch: '#292939',
  bgInput: '#292939',
  bgSubtle: '#292939',
  bgHover: '#292939',

  // Borders & Dividers
  borderLight: '#1F2A3A',
  borderDefault: '#353547',
  borderStrong: '#33435A',
  borderFocused: '#5EEAD4',
  borderError: '#EF5350',

  // Text
  textPrimary: '#F1F5F9',
  textSecondary: '#94A3B8',
  textMuted: '#64748B',
  textLink: '#5EEAD4',
  textError: '#EF5350',

  // Navigation & Bottom Bar
  bottomBarBg: '#122B2A',
  bottomBarBorder: '#353547',
  tabActive: '#5EEAD4',
  tabActiveBg: '#134E4A',
  tabInactive: '#94A3B8',
  unreadBadge: '#5EEAD4',

  // Priority Tags (Dark Mode - subtle translucent accents, low glare)
  priority: {
    High: { bg: 'rgba(239, 68, 68, 0.12)', text: '#FCA5A5', dot: '#EF4444', border: 'rgba(239, 68, 68, 0.22)' },
    Medium: { bg: 'rgba(245, 158, 11, 0.12)', text: '#FCD34D', dot: '#EAB308', border: 'rgba(245, 158, 11, 0.22)' },
    Low: { bg: 'rgba(52, 211, 153, 0.10)', text: '#86EFAC', dot: '#22C55E', border: 'rgba(52, 211, 153, 0.20)' },
  },

  // Status Badges (Dark Mode - distinct from priority, calm slate for pending)
  status: {
    Upcoming: { bg: '#134E4A', text: '#99F6E4', dot: '#5EEAD4', border: '#115E59' },
    Pending: { bg: 'rgba(148, 163, 184, 0.10)', text: '#CBD5E1', dot: '#F59E0B', border: 'rgba(148, 163, 184, 0.18)' },
    DonePending: { bg: 'rgba(52, 211, 153, 0.10)', text: '#86EFAC', dot: '#22C55E', border: 'rgba(52, 211, 153, 0.20)' },
    Completed: { bg: 'rgba(52, 211, 153, 0.08)', text: '#6EE7B7', dot: '#10B981', border: 'rgba(52, 211, 153, 0.16)' },
    Cancelled: { bg: 'rgba(100, 116, 139, 0.10)', text: '#94A3B8', dot: '#64748B', border: 'rgba(100, 116, 139, 0.18)' },
    AwaitingAcceptance: { bg: 'rgba(148, 163, 184, 0.10)', text: '#CBD5E1', dot: '#F59E0B', border: 'rgba(148, 163, 184, 0.18)' },
    Declined: { bg: 'rgba(239, 68, 68, 0.12)', text: '#FCA5A5', dot: '#EF4444', border: 'rgba(239, 68, 68, 0.22)' },
  },

  // Read Receipts
  ticks: {
    read: '#5EEAD4',
    delivered: '#64748B',
    sent: '#64748B',
  },

  // Banners
  banner: {
    info: { bg: '#134E4A', text: '#99F6E4', link: '#5EEAD4' },
    warning: { bg: '#362B16', text: '#FBBF24', link: '#E0A93D' },
  },

  // OTP Error
  otpError: {
    bg: '#3B1C22',
    border: '#EF5350',
    text: '#EF5350',
  },
} as const;

export const colors = lightColors;

export const fontFamily = {
  regular: 'Roboto_400Regular',
  medium: 'Roboto_500Medium',
  semiBold: 'Roboto_500Medium',
  bold: 'Roboto_700Bold',
} as const;

export const typography = {
  brandTitle: { fontFamily: fontFamily.semiBold, fontSize: 21, lineHeight: 26, letterSpacing: -0.2 },
  h1: { fontFamily: fontFamily.bold, fontSize: 26, lineHeight: 32, letterSpacing: -0.4 },
  h2: { fontFamily: fontFamily.bold, fontSize: 20, lineHeight: 26, letterSpacing: -0.3 },
  h3: { fontFamily: fontFamily.semiBold, fontSize: 16, lineHeight: 22, letterSpacing: -0.2 },
  body: { fontFamily: fontFamily.regular, fontSize: 14, lineHeight: 20 },
  bodyBold: { fontFamily: fontFamily.semiBold, fontSize: 14, lineHeight: 20 },
  subtext: { fontFamily: fontFamily.regular, fontSize: 13, lineHeight: 18 },
  subtextBold: { fontFamily: fontFamily.semiBold, fontSize: 13, lineHeight: 18 },
  caption: { fontFamily: fontFamily.medium, fontSize: 11, lineHeight: 15 },
  micro: { fontFamily: fontFamily.semiBold, fontSize: 10, lineHeight: 13, letterSpacing: 0.2 },
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radius = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  pill: 999,
} as const;

export const shadows = {
  card: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  fab: {
    shadowColor: '#0F766E',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
  },
  modal: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 24,
    elevation: 10,
  },
} as const;

export const theme = {
  colors: lightColors,
  typography,
  spacing,
  radius,
  shadows,
};
