export const colors = {
  primary: '#0F3D2E', // Deep Cameroonian Forest
  primaryLight: '#195843',
  accent: '#B68D40', // Warm Architectural Brass
  canvas: '#F7F6F2', // Crisp Limestone Neutral
  surface: '#FFFFFF',
  surfaceMuted: '#EFECE6',
  textPrimary: '#141A17',
  textSecondary: '#4F5B54',
  textMuted: '#78837C',
  border: '#E2DFD7',
  success: '#15803D',
  warning: '#B45309',
  error: '#B91C1C',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
} as const;

export const typography = {
  display: { fontSize: 28, lineHeight: 34, fontWeight: '700' as const },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700' as const },
  heading: { fontSize: 18, lineHeight: 24, fontWeight: '600' as const },
  body: { fontSize: 15, lineHeight: 22, fontWeight: '400' as const },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' as const },
} as const;
