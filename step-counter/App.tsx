import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { Accelerometer } from 'expo-sensors';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';

type StepDetectorState = 'idle' | 'armed' | 'refractory';

type Sample = {
  t: number;
  x: number;
  y: number;
  z: number;
  mag: number;
  magHp: number;
  env: number;
};

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

function format1(v: number) {
  return Number.isFinite(v) ? v.toFixed(1) : '0.0';
}

function format2(v: number) {
  return Number.isFinite(v) ? v.toFixed(2) : '0.00';
}

export default function App() {
  const [hasSensor, setHasSensor] = useState<boolean | null>(null);
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState(0);
  const [sessionStartMs, setSessionStartMs] = useState<number | null>(null);
  const [lastStepMs, setLastStepMs] = useState<number | null>(null);
  const [vibrateOnStep, setVibrateOnStep] = useState(true);
  const [sensitivity, setSensitivity] = useState(0.55);

  const [lastSample, setLastSample] = useState<Sample | null>(null);

  const subRef = useRef<ReturnType<typeof Accelerometer.addListener> | null>(null);
  const detectorStateRef = useRef<StepDetectorState>('idle');
  const baselineRef = useRef(9.81);
  const hpRef = useRef(0);
  const envRef = useRef(0);
  const prevEnvRef = useRef(0);
  const lastPeakMsRef = useRef<number>(0);

  const windowStepTimesRef = useRef<number[]>([]);

  const sampleHz = 50;
  const sampleMs = Math.round(1000 / sampleHz);

  const minStepIntervalMs = 280;
  const refractoryMs = 220;

  const hpAlpha = 0.92;
  const envAlpha = 0.80;

  const threshold = useMemo(() => {
    return clamp(0.25 + sensitivity * 0.9, 0.25, 1.20);
  }, [sensitivity]);

  const distanceMeters = useMemo(() => {
    const strideM = 0.75;
    return steps * strideM;
  }, [steps]);

  const elapsedSec = useMemo(() => {
    if (!sessionStartMs) return 0;
    return Math.max(0, (Date.now() - sessionStartMs) / 1000);
  }, [sessionStartMs, steps, running]);

  const stepsPerMin = useMemo(() => {
    const now = Date.now();
    const windowMs = 60_000;
    const arr = windowStepTimesRef.current;
    while (arr.length && now - arr[0] > windowMs) arr.shift();
    return arr.length;
  }, [steps, lastStepMs]);

  async function checkAvailability() {
    try {
      const available = await Accelerometer.isAvailableAsync();
      setHasSensor(available);
    } catch {
      setHasSensor(false);
    }
  }

  function resetSession() {
    setSteps(0);
    setSessionStartMs(running ? Date.now() : null);
    setLastStepMs(null);
    setLastSample(null);
    detectorStateRef.current = 'idle';
    baselineRef.current = 9.81;
    hpRef.current = 0;
    envRef.current = 0;
    prevEnvRef.current = 0;
    lastPeakMsRef.current = 0;
    windowStepTimesRef.current = [];
  }

  function stop() {
    subRef.current?.remove();
    subRef.current = null;
    setRunning(false);
  }

  function start() {
    if (subRef.current) return;
    setRunning(true);
    setSessionStartMs((prev) => prev ?? Date.now());
    Accelerometer.setUpdateInterval(sampleMs);

    subRef.current = Accelerometer.addListener(({ x, y, z }) => {
      const t = Date.now();
      const mag = Math.sqrt(x * x + y * y + z * z) * 9.81;

      const b = baselineRef.current;
      baselineRef.current = 0.98 * b + 0.02 * mag;
      const magNoG = mag - baselineRef.current;

      const hpPrev = hpRef.current;
      const hp = hpAlpha * hpPrev + (1 - hpAlpha) * magNoG;
      hpRef.current = hp;

      const envPrev = envRef.current;
      const env = envAlpha * envPrev + (1 - envAlpha) * Math.abs(hp);
      envRef.current = env;

      const prevEnv = prevEnvRef.current;
      prevEnvRef.current = env;

      const state = detectorStateRef.current;
      const now = t;
      const sincePeak = now - lastPeakMsRef.current;

      const rising = env > prevEnv;
      const crossedUp = prevEnv < threshold && env >= threshold;
      const crossedDown = prevEnv >= threshold && env < threshold;

      if (state === 'idle') {
        detectorStateRef.current = 'armed';
      } else if (state === 'armed') {
        if (crossedUp && rising && sincePeak >= minStepIntervalMs) {
          lastPeakMsRef.current = now;
          detectorStateRef.current = 'refractory';
          setSteps((s) => s + 1);
          setLastStepMs(now);
          windowStepTimesRef.current.push(now);
          if (vibrateOnStep) {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          }
        }
      } else if (state === 'refractory') {
        if (sincePeak >= refractoryMs && crossedDown) {
          detectorStateRef.current = 'armed';
        } else if (sincePeak >= minStepIntervalMs) {
          detectorStateRef.current = 'armed';
        }
      }

      setLastSample({
        t,
        x,
        y,
        z,
        mag,
        magHp: hp,
        env,
      });
    });
  }

  useEffect(() => {
    void checkAvailability();
    return () => {
      subRef.current?.remove();
      subRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      const now = Date.now();
      const windowMs = 60_000;
      const arr = windowStepTimesRef.current;
      while (arr.length && now - arr[0] > windowMs) arr.shift();
    }, 1000);
    return () => clearInterval(id);
  }, [running]);

  const statusText = useMemo(() => {
    if (hasSensor === false) return 'Accelerometer not available on this device.';
    if (hasSensor === null) return 'Checking sensors…';
    return running ? 'Running (foreground)' : 'Stopped';
  }, [hasSensor, running]);

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.title}>Step Counter</Text>
        <Text style={styles.subTitle}>{statusText}</Text>

        <View style={styles.card}>
          <Text style={styles.metricLabel}>Steps</Text>
          <Text style={styles.metricValue}>{steps}</Text>

          <View style={styles.metricsRow}>
            <View style={styles.metricBox}>
              <Text style={styles.smallLabel}>Steps/min</Text>
              <Text style={styles.smallValue}>{stepsPerMin}</Text>
            </View>
            <View style={styles.metricBox}>
              <Text style={styles.smallLabel}>Distance</Text>
              <Text style={styles.smallValue}>{format2(distanceMeters)} m</Text>
            </View>
            <View style={styles.metricBox}>
              <Text style={styles.smallLabel}>Time</Text>
              <Text style={styles.smallValue}>{format1(elapsedSec)} s</Text>
            </View>
          </View>
        </View>

        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Pressable
              style={[styles.button, running ? styles.buttonDanger : styles.buttonPrimary]}
              onPress={() => {
                if (running) stop();
                else start();
              }}
              disabled={hasSensor !== true}
            >
              <Text style={styles.buttonText}>{running ? 'Stop' : 'Start'}</Text>
            </Pressable>

            <Pressable style={[styles.button, styles.buttonNeutral]} onPress={resetSession}>
              <Text style={styles.buttonText}>Reset</Text>
            </Pressable>
          </View>

          <View style={styles.rowBetween}>
            <Text style={styles.rowLabel}>Vibrate on step</Text>
            <Switch value={vibrateOnStep} onValueChange={setVibrateOnStep} />
          </View>

          <View style={styles.rowBetween}>
            <Text style={styles.rowLabel}>Sensitivity</Text>
            <Text style={styles.rowValue}>{format2(sensitivity)}</Text>
          </View>
          <View style={styles.rowBetween}>
            <Pressable
              style={[styles.smallButton, styles.smallButtonNeutral]}
              onPress={() => setSensitivity((s) => clamp(s - 0.05, 0.1, 1.0))}
            >
              <Text style={styles.smallButtonText}>-</Text>
            </Pressable>
            <Text style={styles.helpText}>Threshold: {format2(threshold)}</Text>
            <Pressable
              style={[styles.smallButton, styles.smallButtonNeutral]}
              onPress={() => setSensitivity((s) => clamp(s + 0.05, 0.1, 1.0))}
            >
              <Text style={styles.smallButtonText}>+</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#0B1220',
  },
  container: {
    padding: 16,
    gap: 12,
  },
  title: {
    color: '#E5E7EB',
    fontSize: 24,
    fontWeight: '700',
  },
  subTitle: {
    color: '#A7B0C0',
    fontSize: 14,
  },
  card: {
    backgroundColor: '#111A2E',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#1E2A46',
    gap: 10,
  },
  metricLabel: {
    color: '#A7B0C0',
    fontSize: 14,
  },
  metricValue: {
    color: '#E5E7EB',
    fontSize: 44,
    fontWeight: '800',
    marginTop: 2,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  metricBox: {
    flex: 1,
    padding: 10,
    backgroundColor: '#0C1426',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#1E2A46',
  },
  smallLabel: {
    color: '#A7B0C0',
    fontSize: 12,
  },
  smallValue: {
    color: '#E5E7EB',
    fontSize: 18,
    fontWeight: '700',
    marginTop: 4,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  rowLabel: {
    color: '#E5E7EB',
    fontSize: 14,
  },
  rowValue: {
    color: '#A7B0C0',
    fontSize: 14,
  },
  button: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonPrimary: {
    backgroundColor: '#2563EB',
  },
  buttonDanger: {
    backgroundColor: '#DC2626',
  },
  buttonNeutral: {
    backgroundColor: '#334155',
    maxWidth: 120,
    flexGrow: 0,
    flexBasis: 120,
    marginLeft: 10,
  },
  buttonText: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '700',
  },
  smallButton: {
    width: 44,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallButtonNeutral: {
    backgroundColor: '#334155',
  },
  smallButtonText: {
    color: '#F8FAFC',
    fontSize: 18,
    fontWeight: '700',
  },
  helpText: {
    color: '#94A3B8',
    fontSize: 12,
    textAlign: 'center',
  },
  sectionTitle: {
    color: '#E5E7EB',
    fontSize: 14,
    fontWeight: '700',
  },
  mono: {
    color: '#A7B0C0',
    fontFamily: 'monospace',
    fontSize: 12,
  },
});
