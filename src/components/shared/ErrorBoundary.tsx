import React, { Component, ErrorInfo, ReactNode } from 'react';
import { View, StyleSheet, Appearance } from 'react-native';
import { Text } from '../ui/Text';
import { Button } from '../ui/Button';

interface Props {
  children?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[ErrorBoundary] Uncaught error:', error, errorInfo);
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  public render() {
    if (this.state.hasError) {
      const isDark = Appearance.getColorScheme() !== 'light';
      return (
        <View
          style={[
            styles.container,
            { backgroundColor: isDark ? '#0F0F14' : '#FAF8F5' },
          ]}
        >
          <Text
            variant="h2"
            style={[styles.title, { color: isDark ? '#E07B7B' : '#B92C20' }]}
          >
            Something went wrong
          </Text>
          <Text
            variant="body"
            style={[
              styles.description,
              { color: isDark ? '#A8A8B8' : '#545464' },
            ]}
          >
            {__DEV__ && this.state.error?.message
              ? this.state.error.message
              : 'An unexpected error occurred while rendering this screen. Please try again.'}
          </Text>
          <Button
            label="Try Again"
            onPress={this.handleReset}
            style={styles.button}
          />
        </View>
      );
    }

    return this.props.children;
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  title: {
    fontWeight: 'bold',
    marginBottom: 8,
    textAlign: 'center',
  },
  description: {
    textAlign: 'center',
    marginBottom: 24,
    lineHeight: 22,
  },
  button: {
    minWidth: 160,
  },
});
