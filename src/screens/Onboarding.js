import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Mark } from '../components';
import { onboardingImage } from '../library';
import { NATIVE, SWEEP_IN } from '../motion';
import { COLORS, FONTS, s, T, useFit } from '../theme';

const REASONS = [
  { label: 'Finding design inspiration', top: 273 },
  { label: 'Researching a time period', top: 361 },
  { label: 'Learning about art history', top: 448 },
  { label: 'Using it for school', top: 535 },
];

// The intro after the logo (Figma "Onboarding 10–16"): three lines of text over a stream of
// archive photos that rise in from the bottom left, crest above the middle and sink off the
// right. Text sizes and positions are the frames' own.
const INTRO = [
  { title: 'Welcome!', body: 'With Rummage, you\ncan look through history, exploring real photos from public archives', top: 268, width: 241 },
  { body: 'Find inspiration for your next project, discovering ideas hidden in the visuals of the past.', top: 226, width: 264 },
  { body: 'Search and filter by what you\u2019re looking for, narrowing the archives to the images you need.', top: 229, width: 271 },
];
const STAGE_MS = 3400; // each line shows this long, unless tapped on sooner
const STREAM = ['radiolaria', 'cat', 'peel', 'ib', 'baseball', 'deer']; // in the frames' order
const CROSS_MS = 9000; // one photo's trip from the left edge to the right
const GAP_MS = 2000; // between photos setting off (about 105pt apart, as in the frames)
const PHOTO_W = 108; // at the crest; smaller at the ends
const PHOTO_H = PHOTO_W * (450 / 330);
// The arc, traced from the photos' places across the frames: centre x, centre y and width.
const ARC = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
const arcX = (u) => -40 + 470 * u;
const arcY = (u) => 482 + 168 * (2 * u - 1) ** 2;
const arcW = (u) => 60 + 48 * (1 - (2 * u - 1) ** 2);

function Splash({ onDone, shift }) {
  const [rise] = useState(() => new Animated.Value(0));
  const [drop] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.sequence([
      Animated.timing(rise, { toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE }),
      Animated.delay(80),
      Animated.timing(drop, { toValue: 1, duration: 340, easing: Easing.in(Easing.quad), useNativeDriver: NATIVE }),
    ]).start();
    // The mark settles at 940ms; hold it briefly, then move on.
    const timer = setTimeout(onDone, 1400);
    return () => clearTimeout(timer);
  }, []);

  const size = { width: s(159), height: s(125) };
  return (
    <Pressable style={[styles.fill, { top: 0 - s(shift / 2) }]} onPress={onDone} accessibilityLabel="Skip intro">
      <Animated.View style={[styles.mark, { transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [-s(276), 0] }) }], opacity: rise.interpolate({ inputRange: [0, 0.15], outputRange: [0, 1], extrapolate: 'clamp' }) }]}>
        <Mark {...size} parts={['under']} />
      </Animated.View>
      <Animated.View style={[styles.mark, { opacity: drop.interpolate({ inputRange: [0, 0.2], outputRange: [0, 1], extrapolate: 'clamp' }), transform: [{ translateY: drop.interpolate({ inputRange: [0, 1], outputRange: [-s(64), 0] }) }] }]}>
        <Mark {...size} parts={['over']} />
      </Animated.View>
      <T style={styles.word}>Rummage</T>
    </Pressable>
  );
}

// One photo in the stream: it waits off the left edge until its turn, travels the arc,
// and rests off the right edge after.
function StreamPhoto({ name, clock, index }) {
  const input = ARC.map((u) => (index * GAP_MS + u * CROSS_MS) / 1000);
  const along = (f) => clock.interpolate({ inputRange: input, outputRange: ARC.map(f), extrapolate: 'clamp' });
  return (
    <Animated.Image
      source={onboardingImage(`onb-${name}`)}
      resizeMode="cover"
      style={[styles.streamPhoto, {
        transform: [
          { translateX: along((u) => s(arcX(u) - PHOTO_W / 2)) },
          { translateY: along((u) => s(arcY(u) - PHOTO_H / 2)) },
          { scale: along((u) => arcW(u) / PHOTO_W) },
        ],
      }]}
    />
  );
}

function Intro({ onDone, shift }) {
  const [stage, setStage] = useState(0);
  const [clock] = useState(() => new Animated.Value(0)); // seconds since the intro began
  const [shown] = useState(() => new Animated.Value(0)); // the current line sweeping in
  const done = useRef(false);
  const stageRef = useRef(0);

  useEffect(() => {
    const last = (STREAM.length - 1) * GAP_MS + CROSS_MS;
    const run = Animated.timing(clock, { toValue: last / 1000, duration: last, easing: Easing.linear, useNativeDriver: NATIVE });
    run.start();
    return () => run.stop();
  }, [clock]);

  // Tap, or wait: the next line, and after the last, the question.
  const next = () => {
    if (done.current) return;
    if (stageRef.current < INTRO.length - 1) {
      stageRef.current += 1;
      setStage(stageRef.current);
    } else {
      done.current = true;
      onDone();
    }
  };
  const nextRef = useRef(next);
  useEffect(() => { nextRef.current = next; });
  // Each line sweeps in and holds before handing over.
  useEffect(() => {
    shown.setValue(0);
    Animated.timing(shown, { toValue: 1, ...SWEEP_IN, duration: 600 }).start();
    const timer = setTimeout(() => nextRef.current(), STAGE_MS);
    return () => clearTimeout(timer);
  }, [stage, shown]);

  const line = INTRO[stage];
  const sweep = { opacity: shown, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [s(14), 0] }) }] };
  return (
    <Pressable style={[styles.fill, { top: 0 - s(shift) }]} onPress={next} accessibilityLabel="Next">
      {STREAM.map((name, i) => <StreamPhoto key={name} name={name} clock={clock} index={i} />)}
      <Animated.View key={stage} style={sweep} pointerEvents="none">
        {!!line.title && <T style={styles.welcome}>{line.title}</T>}
        <T style={[styles.introText, { top: s(line.top), width: s(line.width), left: s((393 - line.width) / 2) }]}>{line.body}</T>
      </Animated.View>
    </Pressable>
  );
}

function Reasons({ onDone, shift }) {
  const [chosen, setChosen] = useState(null);
  const choose = (i) => {
    setChosen(i);
    setTimeout(() => onDone(i), 450);
  };
  return (
    <View style={[styles.fill, { top: 0 - s(shift) }]}>
      <T style={styles.why}>what brought you{'\n'}to Rummage?</T>
      {REASONS.map((r, i) => (
        <Pressable key={r.label} onPress={() => choose(i)} accessibilityRole="checkbox" accessibilityState={{ checked: chosen === i }} style={[styles.reason, { top: s(r.top) }]}>
          <T style={styles.reasonText}>{r.label}</T>
          <View style={[styles.box, chosen === i && styles.boxOn]} />
        </Pressable>
      ))}
      <Pressable onPress={() => onDone(null)} accessibilityRole="button" hitSlop={s(12)} style={styles.skip}>
        <T style={styles.skipText}>Skip for now</T>
        <Svg width={s(17)} height={s(17)} viewBox="0 0 17 17" fill="none">
          <Path d="M3 8.5h10M9.5 5l3.5 3.5L9.5 12" stroke={COLORS.paper} strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Pressable>
    </View>
  );
}

// Logo → intro → "what brought you to Rummage?" → home. Returning users see only the logo.
export default function Onboarding({ returning, onDone }) {
  const [stage, setStage] = useState('splash');
  const { shift } = useFit();
  if (stage === 'splash') return <Splash shift={shift} onDone={() => (returning ? onDone() : setStage('intro'))} />;
  if (stage === 'intro') return <Intro shift={shift} onDone={() => setStage('reasons')} />;
  return <Reasons shift={shift} onDone={onDone} />;
}

const styles = StyleSheet.create({
  fill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: COLORS.ink, overflow: 'hidden' },
  mark: { position: 'absolute', left: s(117), top: s(324) },
  word: { position: 'absolute', left: 0, right: 0, top: s(452), textAlign: 'center', fontSize: s(34), fontFamily: FONTS.serifBold },
  welcome: { position: 'absolute', left: 0, right: 0, top: s(158), textAlign: 'center', fontSize: s(43), lineHeight: s(56) },
  introText: { position: 'absolute', textAlign: 'center', fontFamily: FONTS.sans, fontSize: s(22), lineHeight: s(26) },
  streamPhoto: { position: 'absolute', left: 0, top: 0, width: s(PHOTO_W), height: s(PHOTO_H) },
  why: { position: 'absolute', left: 0, right: 0, top: s(180), textAlign: 'center', fontSize: s(22), lineHeight: s(26) },
  reason: { position: 'absolute', left: s(43), width: s(307), height: s(68), borderWidth: 0.5, borderColor: COLORS.paper, borderRadius: s(12), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: s(14), paddingRight: s(16) },
  reasonText: { fontFamily: FONTS.sans, fontSize: s(20) },
  box: { width: s(22), height: s(22), borderWidth: 0.5, borderColor: COLORS.paper, borderRadius: s(11) },
  boxOn: { backgroundColor: COLORS.blue, borderColor: COLORS.blue },
  skip: { position: 'absolute', left: 0, right: 0, top: s(678), flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: s(5) },
  skipText: { fontFamily: FONTS.sans, fontSize: s(15) },
});
