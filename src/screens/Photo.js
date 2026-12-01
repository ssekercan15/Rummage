import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Dimensions, Linking, PanResponder, Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { ArchiveImage, BackIcon, Masonry, PillButton } from '../components';
import { glide, SWEEP_IN, SWEEP_OUT } from '../motion';
import { byId, imageFor, sameTimePeriod, setFor, similarSubject } from '../library';
import { citationHtml, citationParts, citationText, rememberedStyle, rememberStyle, STYLES } from '../cite';
import { EDGE, swipeOf, SwipeClaim, trackStart } from '../swipeBack';
import { COLORS, FONTS, s, T, useFit } from '../theme';

const BATCH = 12;
const LINES = 4; // text blocks show this many lines until "More"
const WIDTH = Dimensions.get('window').width;
const START = 10; // px of sideways movement before a swipe takes over
const HERO_W = 351;
const HERO_H = 400; // until the image loads and its own shape is known
const HERO_MIN_H = 200;
const HERO_MAX_H = 560; // taller images show whole, narrower, inside this
const HERO_GAP = 12;
const MAX_DOTS = 7;

// Dots under a set's image. Long sets show a sliding window of MAX_DOTS, with the
// end dots smaller to say "there's more this way".
function Dots({ count, index }) {
  const first = count <= MAX_DOTS ? 0 : Math.min(Math.max(index - Math.floor(MAX_DOTS / 2), 0), count - MAX_DOTS);
  const shown = Math.min(count, MAX_DOTS);
  return (
    <View style={styles.dots} accessibilityRole="text" accessibilityLabel={`${index + 1} of ${count} in this set`}>
      {Array.from({ length: shown }, (_, k) => {
        const i = first + k;
        const edge = count > MAX_DOTS && ((k === 0 && first > 0) || (k === shown - 1 && first + shown < count));
        return <View key={i} style={[styles.dot, i === index && styles.dotOn, edge && styles.dotSmall]} />;
      })}
    </View>
  );
}

// A block of text that shows LINES lines, with More/Less once it runs longer.
function Expandable({ label, text, children }) {
  const [open, setOpen] = useState(false);
  // Long text gets "More" straight away; onTextLayout confirms it on phones (web doesn't fire it).
  const [long, setLong] = useState(text.length > 170);
  return (
    <View style={styles.block}>
      <T style={styles.label}>{label}</T>
      <T style={styles.blockText} numberOfLines={open ? undefined : LINES}
        onTextLayout={({ nativeEvent }) => { if (!open && nativeEvent.lines.length >= LINES) setLong(true); }}>
        {text}
      </T>
      {long && (
        <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }} hitSlop={s(8)}>
          <T style={styles.more}>{open ? 'Less' : 'More'}</T>
        </Pressable>
      )}
      {children}
    </View>
  );
}

// What the archive says about the photo, the Wikipedia summary of its subject,
// catalogue details, and subjects that open a search.
function Context({ photo, onSearch }) {
  const c = photo.ctx || {};
  const rows = [
    ['Medium', c.medium],
    ['Place', c.place],
    ['Collection', c.coll?.name, c.coll?.url],
    ['Credit', c.credit],
  ].filter(([, v]) => v);
  if (!c.about && !c.wiki && !rows.length && !c.subjects?.length) return null;
  return (
    <View style={styles.ctx}>
      {!!c.about && (
        <Expandable key={`a-${photo.id}`} label={photo.source === 'Public Domain Image Archive' && c.coll ? 'About the collection' : photo.id.startsWith('ix-') ? 'From the Index of Medieval Art' : 'About this photo'} text={c.about} />
      )}
      {!!c.wiki && (
        <Expandable key={`w-${photo.id}`} label={`About ${c.wiki.name}`} text={c.wiki.text}>
          <Pressable onPress={() => Linking.openURL(c.wiki.url)} accessibilityRole="link" style={styles.src}>
            <T style={styles.srcText}>From Wikipedia ↗</T>
          </Pressable>
        </Expandable>
      )}
      {rows.length > 0 && (
        <View style={styles.rows}>
          {rows.map(([k, v, url]) => (
            <View key={k} style={styles.row}>
              <T style={styles.rowKey}>{k}</T>
              {url ? (
                <Pressable onPress={() => Linking.openURL(url)} accessibilityRole="link" style={styles.rowVal}>
                  <T style={[styles.rowText, styles.underline]}>{v} ↗</T>
                </Pressable>
              ) : (
                <T style={[styles.rowText, styles.rowVal]}>{v}</T>
              )}
            </View>
          ))}
        </View>
      )}
      {!!c.subjects?.length && (
        <View>
          <T style={styles.label}>Subjects</T>
          <View style={styles.tags}>
            {c.subjects.map((t) => (
              <Pressable key={t} onPress={() => onSearch?.(t)} accessibilityRole="button" accessibilityLabel={`Search for ${t}`} style={styles.tag}>
                <T style={styles.tagText}>{t}</T>
              </Pressable>
            ))}
          </View>
        </View>
      )}
      <View style={styles.rule} />
    </View>
  );
}

// Copy a citation: in a browser as rich text too, so the title stays italic when pasted
// into a document; on phones as plain text.
async function copyCitation(parts) {
  const text = citationText(parts);
  if (Platform.OS === 'web' && typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([citationHtml(parts)], { type: 'text/html' }),
      })]);
      return;
    } catch { /* fall back to plain text */ }
  }
  await Clipboard.setStringAsync(text);
}

// Share a photo: the phone's share sheet (or the browser's, where it has one) with the title
// and the archive's page for it. Browsers without one get the link copied instead.
// Resolves true when the link was copied, so the button can say so.
async function sharePhoto(photo) {
  const text = [photo.title, photo.link].filter(Boolean).join('\n');
  if (Platform.OS === 'web' && !navigator.share) {
    await Clipboard.setStringAsync(text);
    return true;
  }
  await Share.share(Platform.OS === 'ios' && photo.link ? { message: photo.title, url: photo.link } : { message: text });
  return false;
}

// "Cite this image": the citation in Chicago, MLA or APA, with a copy button.
function Cite({ photo }) {
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState(rememberedStyle);
  const [copied, setCopied] = useState(null); // the citation text last copied
  const parts = citationParts(photo, style);
  const text = citationText(parts);
  const pick = (st) => { rememberStyle(st); setStyle(st); };
  const copy = () => copyCitation(parts).then(() => setCopied(text)).catch(() => {});
  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(null), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <View style={styles.cite}>
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }} hitSlop={s(8)} style={styles.citeToggle}>
        <T style={styles.citeToggleText}>{open ? 'Hide citation' : 'Cite this image'}</T>
      </Pressable>
      {open && (
        <View style={styles.citeBox}>
          <View style={styles.citeStyles}>
            {STYLES.map((st) => (
              <Pressable key={st} onPress={() => pick(st)} accessibilityRole="button" accessibilityState={{ selected: st === style }} style={[styles.citeStyle, st === style && styles.citeStyleOn]}>
                <T style={[styles.citeStyleText, st === style && styles.citeStyleTextOn]}>{st}</T>
              </Pressable>
            ))}
          </View>
          <T selectable style={styles.citeText}>
            {parts.map((p, i) => <T key={i} style={p.i && styles.citeTitle}>{p.t}</T>)}
          </T>
          <Pressable onPress={copy} accessibilityRole="button" accessibilityLabel={`Copy ${style} citation`} style={[styles.copy, copied === text && styles.copyDone]}>
            <T style={styles.copyText}>{copied === text ? 'Copied' : 'Copy'}</T>
          </Pressable>
        </View>
      )}
    </View>
  );
}

// sequence: ids of the grid this photo was opened from, and at: its place there. Swiping
// left or right moves along that grid (onMove(id, at)). When the photo is part of a set,
// swiping on the image moves through the set first (onMove(id)), with dots underneath.
// setStart: the photo tapped to get here, where its set begins.
export default function Photo({ photo, setStart, sequence, at, saved, onBack, onSave, onOpenPhoto, onSearch, onMove }) {
  const { barShift } = useFit();
  const [linkCopied, setLinkCopied] = useState(null); // photo id whose link was just copied
  useEffect(() => {
    if (!linkCopied) return undefined;
    const timer = setTimeout(() => setLinkCopied(null), 1800);
    return () => clearTimeout(timer);
  }, [linkCopied]);
  const scroll = useRef(null);
  const [chosenTab, setTab] = useState(photo.year ? 'time' : 'subject');
  const tab = photo.year ? chosenTab : 'subject';
  // How many related photos show; a new photo starts again from one batch.
  const [shownCount, setShownCount] = useState({ id: photo.id, n: BATCH });
  const count = shownCount.id === photo.id ? shownCount.n : BATCH;
  const setCount = (change) => setShownCount((c) => ({ id: photo.id, n: typeof change === 'function' ? change(c.id === photo.id ? c.n : BATCH) : change }));
  useEffect(() => { scroll.current?.scrollTo({ y: 0, animated: false }); }, [photo.id]);

  // The image shows whole, in a box of its own shape (within limits). Shapes are stored in the
  // library (photo.r, height / width), so the box is right before the image arrives; a photo
  // without one learns its shape when the image loads.
  const [shapes, setShapes] = useState({}); // photo id -> height / width, learned on load
  const shapeOf = (p) => p.r || shapes[p.id];
  const heroH = shapeOf(photo) ? Math.min(Math.max(s(HERO_W) * shapeOf(photo), s(HERO_MIN_H)), s(HERO_MAX_H)) : s(HERO_H);
  const learnShape = (id) => (e) => {
    const { width, height } = e?.source || {};
    if (width && height && !byId.get(id)?.r) setShapes((m) => (m[id] ? m : { ...m, [id]: height / width }));
  };

  // A set begins at the photo that was tapped, then runs on in order and wraps round to the
  // ones before it, so the first dot is always the photo chosen.
  const set = useMemo(() => {
    const all = setFor(photo);
    if (!all) return null;
    const from = Math.max(0, all.findIndex((p) => p.id === setStart));
    return [...all.slice(from), ...all.slice(0, from)];
  }, [photo, setStart]);
  const setIndex = set ? set.indexOf(photo) : 0;
  const step = s(HERO_W + HERO_GAP);
  const [pageX] = useState(() => new Animated.Value(0)); // the whole page, between photos
  const [trackX] = useState(() => new Animated.Value(-setIndex * step)); // the image row, within a set
  const scrollY = useRef(0);
  const rootY = useRef(0);
  const rootRef = useRef(null);
  const busy = useRef(false); // a move is animating; ignore new swipes until it lands
  const entering = useRef(0); // the side the next photo slides in from (1 right, -1 left)
  const gesture = useRef(null);
  // Latest values, for the gesture handlers (which are made once).
  const live = useRef({});
  useLayoutEffect(() => { live.current = { photo, set, setIndex, sequence, at, onMove, heroH }; });

  // A new photo: line its set's image row up, and slide the page in if it came from a swipe.
  useLayoutEffect(() => {
    trackX.setValue(-setIndex * step);
    if (!entering.current) return;
    pageX.setValue(entering.current * WIDTH);
    entering.current = 0;
    Animated.timing(pageX, { toValue: 0, ...SWEEP_IN }).start(() => { busy.current = false; });
  }, [photo.id, setIndex, step, pageX, trackX]);

  // The photo a swipe leads to: dir 1 is the next one (swiping left), -1 the one before.
  const neighbour = (mode, dir) => {
    const v = live.current;
    if (mode === 'set') {
      const p = v.set?.[v.setIndex + dir];
      return p ? { id: p.id } : null;
    }
    const i = (v.at ?? -1) + dir;
    const id = v.sequence?.[i];
    return i >= 0 && id && id !== v.photo.id && byId.has(id) ? { id, at: i } : null;
  };
  // A swipe that starts on the image of a set moves through the set, until its end.
  // w: a swipe from swipeOf, { x0, y0, dx, dy } measured from where the finger went down.
  const inHero = (w) => {
    const top = rootY.current + s(113) - scrollY.current;
    return w.y0 >= top && w.y0 <= top + live.current.heroH;
  };
  const modeFor = (w) => {
    const dir = w.dx < 0 ? 1 : -1;
    if (live.current.set && inHero(w) && neighbour('set', dir)) return 'set';
    return neighbour('page', dir) ? 'page' : null;
  };

  // Swiping right with nothing before this photo is left to the back swipe.
  const setClaim = useContext(SwipeClaim);
  useEffect(() => {
    if (!setClaim) return undefined;
    // Mid-move, keep the swipe too (it's ignored), so a quick second swipe never turns into "back".
    setClaim((w) => w.x0 >= EDGE && (busy.current || modeFor(w) !== null));
    return () => setClaim(null);
  });

  const finish = (e, g) => {
    const { mode, dir, blocked } = gesture.current || {};
    gesture.current = null;
    if (!mode) return;
    const travel = -(swipeOf(e, start.current).dx + g.vx * 180) * dir; // how far toward the neighbour, counting a flick
    const target = !blocked && travel > (mode === 'set' ? step : WIDTH) * 0.3 ? neighbour(mode, dir) : null;
    if (mode === 'set') {
      const base = -live.current.setIndex * step;
      if (!target) { Animated.spring(trackX, { toValue: base, ...glide(g.vx) }).start(); return; }
      busy.current = true;
      Animated.timing(trackX, { toValue: base - dir * step, ...SWEEP_IN }).start(() => {
        busy.current = false;
        live.current.onMove(target.id);
      });
      return;
    }
    if (!target) { Animated.spring(pageX, { toValue: 0, ...glide(g.vx) }).start(); return; }
    busy.current = true;
    Animated.timing(pageX, { toValue: -dir * WIDTH, ...SWEEP_OUT }).start(() => {
      entering.current = dir;
      live.current.onMove(target.id, target.at);
    });
  };

  const start = useRef({ x: 0, y: 0 });
  // The refs below are read only inside gesture handlers, never while rendering.
  // eslint-disable-next-line react-hooks/refs
  const [pan] = useState(() => PanResponder.create({
    onStartShouldSetPanResponderCapture: trackStart(start),
    onMoveShouldSetPanResponderCapture: (e) => {
      const w = swipeOf(e, start.current);
      if (busy.current || Math.abs(w.dx) <= START || Math.abs(w.dx) < Math.abs(w.dy) * 2) return false;
      if (w.dx > 0 && w.x0 < EDGE) return false; // from the left edge: back
      const mode = modeFor(w);
      if (w.dx > 0 && !mode) return false; // nothing before this photo: back
      // Nothing after it: still follow the finger a little, then glide back.
      gesture.current = { mode: mode || 'page', dir: w.dx < 0 ? 1 : -1, blocked: !mode };
      return true;
    },
    onPanResponderGrant: () => { pageX.stopAnimation(); trackX.stopAnimation(); },
    onPanResponderMove: (e) => {
      const { mode, blocked } = gesture.current || {};
      const moved = swipeOf(e, start.current).dx;
      const dx = (moved - Math.sign(moved) * START) * (blocked ? 0.25 : 1);
      if (mode === 'set') trackX.setValue(-live.current.setIndex * step + dx);
      else pageX.setValue(dx);
    },
    onPanResponderRelease: (e, g) => finish(e, g),
    onPanResponderTerminate: (e, g) => finish(e, g),
  }));

  // Work out the related photos only once the page has finished sweeping in (also after
  // each swipe to another photo), so that heavy work never makes the motion stutter.
  const [readyId, setReadyId] = useState(null);
  const ready = readyId === photo.id;
  useEffect(() => {
    // Wait out the sweep-in, then use the next idle moment. (InteractionManager is gone from
    // React Native; requestIdleCallback is its replacement where available.)
    let idle = null;
    const done = () => setReadyId(photo.id);
    const timer = setTimeout(() => {
      if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(done, { timeout: 300 });
      else done();
    }, SWEEP_IN.duration + 60);
    return () => {
      clearTimeout(timer);
      if (idle !== null && typeof cancelIdleCallback === 'function') cancelIdleCallback(idle);
    };
  }, [photo.id]);
  const matches = useMemo(() => (!ready ? [] : tab === 'time' ? sameTimePeriod(photo) : similarSubject(photo)), [ready, photo, tab]);
  const meta = [photo.dateText || photo.year, photo.who].filter(Boolean).join(' · ');

  const choose = (next) => {
    setTab(next);
    setCount(BATCH);
  };
  const loadMoreNearEnd = ({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
    scrollY.current = contentOffset.y;
    if (contentOffset.y + layoutMeasurement.height > contentSize.height - s(500)) {
      setCount((c) => Math.min(c + BATCH, matches.length));
    }
  };

  return (
    <View ref={rootRef} {...pan.panHandlers} style={[styles.root, { top: 0 - s(barShift) }]}
      onLayout={() => rootRef.current?.measureInWindow?.((x, y) => { rootY.current = y; })}>
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX: pageX }] }]}>
      <ScrollView ref={scroll} style={styles.scroll} showsVerticalScrollIndicator={false} onScroll={loadMoreNearEnd} scrollEventThrottle={16}>
        <View style={[styles.heroBox, { height: heroH }]}>
          <Animated.View style={[styles.track, { transform: [{ translateX: trackX }] }]}>
            {(set || [photo]).map((p, i) => (
              <View key={p.id} style={[styles.heroSlot, { height: heroH }, !shapeOf(p) && styles.heroWaiting]}>
                {/* Only this image and its neighbours load; the rest of a long set waits. */}
                {Math.abs(i - setIndex) <= 1 && (
                  <ArchiveImage photo={p} prefer="large" placeholder={imageFor(p)} placeholderContentFit="contain" contentFit="contain" onLoad={learnShape(p.id)} style={[styles.hero, { height: heroH }]} transition={200} accessibilityLabel={p.title} />
                )}
              </View>
            ))}
          </Animated.View>
        </View>
        {set && <Dots count={set.length} index={setIndex} />}
        <View style={styles.info}>
          <T style={styles.title}>{photo.title}</T>
          <T style={styles.meta}>{meta}</T>
          {!!photo.link && (
            <Pressable onPress={() => Linking.openURL(photo.link)} accessibilityRole="link">
              <T style={styles.link}>{photo.source} ↗</T>
            </Pressable>
          )}
          <Cite key={photo.id} photo={photo} />
        </View>
        <Context photo={photo} onSearch={onSearch} />
        <View style={styles.tabs}>
          <Pressable onPress={() => choose('subject')} accessibilityRole="button" accessibilityState={{ selected: tab === 'subject' }} style={[styles.tab, tab === 'subject' && styles.tabOn]}>
            <T style={styles.tabText}>Similar Subject</T>
          </Pressable>
          {!!photo.year && (
            <Pressable onPress={() => choose('time')} accessibilityRole="button" accessibilityState={{ selected: tab === 'time' }} style={[styles.tab, tab === 'time' && styles.tabOn]}>
              <T style={styles.tabText}>More from {photo.year}</T>
            </Pressable>
          )}
        </View>
        <Masonry photos={matches.slice(0, count)} onPress={onOpenPhoto} />
      </ScrollView>
      </Animated.View>
      <View style={styles.bar}>
        <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="Back" style={styles.back}><BackIcon /></Pressable>
        <View style={styles.barRight}>
          <PillButton label={linkCopied === photo.id ? 'Link copied' : 'Share'} onPress={() => sharePhoto(photo).then((copied) => copied && setLinkCopied(photo.id)).catch(() => {})} accessibilityLabel={`Share ${photo.title}`} />
          {/* Outline until the photo is in a folder, then blue */}
          <PillButton label="Save" on={saved} onPress={onSave} accessibilityLabel={saved ? 'Saved. Change folders' : 'Save to a folder'} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: COLORS.ink },
  scroll: { position: 'absolute', left: 0, right: 0, top: s(113), bottom: 0 },
  bar: { position: 'absolute', left: s(21), right: s(21), top: s(59), height: s(38), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  barRight: { flexDirection: 'row', gap: s(8) },
  back: { width: s(38), height: s(38), marginLeft: -s(7), alignItems: 'center', justifyContent: 'center' },
  heroBox: { width: s(HERO_W), marginHorizontal: s(21), overflow: 'hidden', borderRadius: s(1) },
  track: { flexDirection: 'row', gap: s(HERO_GAP) },
  heroSlot: { width: s(HERO_W) },
  heroWaiting: { backgroundColor: COLORS.tile }, // grey only while the image is still loading
  hero: { width: s(HERO_W) },
  dots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: s(7), marginTop: s(12) },
  dot: { width: s(7), height: s(7), borderRadius: s(3.5), backgroundColor: '#555' },
  dotOn: { backgroundColor: COLORS.paper },
  dotSmall: { width: s(4.5), height: s(4.5), borderRadius: s(2.25) },
  info: { paddingTop: s(16), paddingHorizontal: s(21) },
  title: { fontFamily: FONTS.serifBold, fontSize: s(23), lineHeight: s(28) },
  meta: { marginTop: s(4), marginBottom: s(4), fontSize: s(14), color: COLORS.muted },
  link: { fontSize: s(14), textDecorationLine: 'underline' },
  cite: { marginTop: s(12) },
  citeToggle: { alignSelf: 'flex-start', height: s(32), paddingHorizontal: s(13), borderWidth: 1, borderColor: '#4a4a4a', borderRadius: s(16), justifyContent: 'center' },
  citeToggleText: { fontFamily: FONTS.sans, fontSize: s(14), color: COLORS.soft },
  citeBox: { marginTop: s(10), padding: s(14), gap: s(12), borderWidth: 1, borderColor: '#262626', borderRadius: s(10), backgroundColor: '#0d0d0d' },
  citeStyles: { flexDirection: 'row', gap: s(6) },
  citeStyle: { height: s(28), paddingHorizontal: s(12), borderRadius: s(14), borderWidth: 0.5, borderColor: '#4a4a4a', justifyContent: 'center' },
  citeStyleOn: { backgroundColor: COLORS.blue, borderColor: COLORS.paper },
  citeStyleText: { fontFamily: FONTS.sans, fontSize: s(13), color: COLORS.soft },
  citeStyleTextOn: { color: COLORS.paper },
  citeText: { fontSize: s(15), lineHeight: s(22), color: COLORS.soft },
  citeTitle: { fontFamily: FONTS.serifItalic },
  copy: { alignSelf: 'flex-start', height: s(32), minWidth: s(80), paddingHorizontal: s(16), borderWidth: 1, borderColor: COLORS.paper, borderRadius: s(16), alignItems: 'center', justifyContent: 'center' },
  copyDone: { backgroundColor: COLORS.blue },
  copyText: { fontFamily: FONTS.sans, fontSize: s(14) },
  ctx: { paddingTop: s(16), paddingHorizontal: s(21), gap: s(18) },
  block: {},
  label: { marginBottom: s(6), fontFamily: FONTS.sans, fontSize: s(12), lineHeight: s(16), letterSpacing: s(0.8), textTransform: 'uppercase', color: COLORS.muted },
  blockText: { fontSize: s(17), lineHeight: s(23), color: COLORS.soft },
  more: { marginTop: s(4), fontFamily: FONTS.sans, fontSize: s(15), textDecorationLine: 'underline' },
  src: { alignSelf: 'flex-start', marginTop: s(6) },
  srcText: { fontFamily: FONTS.sans, fontSize: s(14), color: COLORS.muted, textDecorationLine: 'underline' },
  rows: { gap: s(9) },
  row: { flexDirection: 'row', gap: s(12) },
  rowKey: { width: s(96), paddingTop: s(2), fontFamily: FONTS.sans, fontSize: s(12), lineHeight: s(16), letterSpacing: s(0.8), textTransform: 'uppercase', color: COLORS.muted },
  rowVal: { flex: 1 },
  rowText: { fontSize: s(15), lineHeight: s(20) },
  underline: { textDecorationLine: 'underline' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: s(8) },
  tag: { height: s(32), paddingHorizontal: s(13), borderWidth: 1, borderColor: '#4a4a4a', borderRadius: s(16), justifyContent: 'center' },
  tagText: { fontFamily: FONTS.sans, fontSize: s(14), color: COLORS.soft },
  rule: { height: 1, backgroundColor: '#262626' },
  tabs: { flexDirection: 'row', gap: s(9), marginTop: s(16), marginBottom: s(12), marginLeft: s(20) },
  tab: { width: s(153), height: s(33), borderWidth: 0.5, borderColor: COLORS.paper, borderRadius: s(9), alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: COLORS.blue },
  tabText: { fontSize: s(19) },
});
