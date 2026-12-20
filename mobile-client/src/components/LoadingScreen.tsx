import { useEffect, useState } from 'react'
import {
  AccessibilityInfo,
  Animated,
  ActivityIndicator,
  Easing,
  Image,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { useBusiness } from '@/contexts/BusinessContext'
import { colors, fontSize, spacing } from '@/theme/theme'

/** Shown before Business Settings branding is available. */
const APP_NAME = 'Inventory Manager'

/**
 * Full-screen splash shown while auth/session state resolves. Mirrors the web
 * client's `SplashScreen`: the Business Settings logo and name when available,
 * otherwise the default app name.
 */
export function LoadingScreen() {
  const { name, logo } = useBusiness()
  // Remember which URL failed so a later, valid logo still renders.
  const [failedLogo, setFailedLogo] = useState<string | null>(null)
  const [float] = useState(() => new Animated.Value(0))

  useEffect(() => {
    let cancelled = false
    let animation: Animated.CompositeAnimation | null = null

    AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (cancelled) return
      if (reduced) {
        float.setValue(1)
        return
      }

      animation = Animated.loop(
        Animated.sequence([
          Animated.timing(float, {
            toValue: 1,
            duration: 2200,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(float, {
            toValue: 0,
            duration: 2200,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
        ])
      )
      animation.start()
    })

    return () => {
      cancelled = true
      animation?.stop()
    }
  }, [float])

  const brandStyle = {
    transform: [
      { perspective: 900 },
      {
        rotateY: float.interpolate({
          inputRange: [0, 1],
          outputRange: [-8, 8],
        }),
      },
      {
        translateY: float.interpolate({
          inputRange: [0, 1],
          outputRange: [0, -6],
        }),
      },
    ],
  }

  return (
    <View style={styles.container}>
      <Animated.View style={[styles.brand3d, brandStyle]}>
        {logo && logo !== failedLogo ? (
          <Image
            source={{ uri: logo }}
            style={styles.logo}
            resizeMode="contain"
            onError={() => setFailedLogo(logo)}
          />
        ) : null}
        <Text style={styles.name}>{name || APP_NAME}</Text>
      </Animated.View>
      <ActivityIndicator size="large" color={colors.primary} style={styles.spinner} />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    padding: spacing.lg,
  },
  brand3d: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: { width: 112, height: 112, marginBottom: spacing.md },
  name: {
    fontSize: fontSize.xl,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
  },
  spinner: { marginTop: spacing.lg },
})
