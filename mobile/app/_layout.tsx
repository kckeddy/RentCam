import React from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider } from '../src/contexts/AuthContext';
import { I18nProvider } from '../src/contexts/I18nContext';
import { MarketplaceProvider } from '../src/contexts/MarketplaceContext';
import { colors } from '../src/theme/tokens';

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return null;
    }
    return this.props.children;
  }
}

export default function RootLayout() {
  return (
    <RootErrorBoundary>
      <I18nProvider>
        <AuthProvider>
          <MarketplaceProvider>
            <StatusBar style="dark" />
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: colors.canvas },
                animation: 'fade',
              }}
            />
          </MarketplaceProvider>
        </AuthProvider>
      </I18nProvider>
    </RootErrorBoundary>
  );
}
