import 'react-native';

// React Native Web admite la propiedad CSS abreviada desde StyleSheet.
declare module 'react-native' {
  interface TextStyle {
    textShadow?: string;
  }
}
