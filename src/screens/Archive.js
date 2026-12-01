import { useEffect, useRef, useState } from 'react';
import { Animated, Dimensions, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { ArchiveImage, BackIcon, Masonry, PillButton } from '../components';
import { byId, suggestionsFor } from '../library';
import { NATIVE, SWEEP_IN } from '../motion';
import { shareFolder } from '../folderLink';
import { COLORS, FONTS, s, T, useFit } from '../theme';

const plural = (n) => `${n} image${n === 1 ? '' : 's'}`;
const photosOf = (collection) => collection.photos.map((id) => byId.get(id)).filter(Boolean);

function Card({ collection, onPress }) {
  const covers = photosOf(collection).slice(0, 3);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={styles.card}>
      <View style={styles.cover}>
        {covers[0] && <ArchiveImage photo={covers[0]} style={styles.coverMain} />}
        <View style={styles.coverSide}>
          {covers.slice(1).map((p) => <ArchiveImage key={p.id} photo={p} style={styles.coverSmall} />)}
        </View>
      </View>
      <T style={styles.cardName}>{collection.name}</T>
      <T style={styles.count}>{plural(collection.photos.length)}</T>
    </Pressable>
  );
}

export function Collections({ collections, onOpen, onNew }) {
  const { homeShift } = useFit();
  const total = collections.reduce((n, c) => n + c.photos.length, 0);
  return (
    <View style={[styles.root, { top: 0 - s(homeShift) }]}>
      <View style={styles.pageHead}>
        <T style={styles.pageTitle}>My Archive</T>
        <PillButton label="+ New" onPress={onNew} accessibilityLabel="New folder" />
      </View>
      <T style={styles.summary}>{collections.length} folder{collections.length === 1 ? '' : 's'} · {plural(total)}</T>
      <ScrollView style={styles.cardScroll} contentContainerStyle={styles.cards} showsVerticalScrollIndicator={false}>
        {collections.map((c, i) => <Card key={c.name} collection={c} onPress={() => onOpen(i)} />)}
        {collections.length === 0 && (
          <T style={styles.empty}>No folders yet. Tap + New, or Save on any photo, to start one.</T>
        )}
      </ScrollView>
    </View>
  );
}

// A soft black fade (from the Figma folder frames), so photos slip under the top bar and nav.
function Fade({ height, toBottom, opacity = 1 }) {
  const id = toBottom ? 'fadeDown' : 'fadeUp';
  return (
    <Animated.View pointerEvents="none" style={[styles.fade, toBottom ? { bottom: -s(49) } : { top: 0 }, { height: s(height), opacity }]}>
    <Svg width="100%" height="100%">
      <Defs>
        <LinearGradient id={id} x1="0" y1={toBottom ? '0' : '1'} x2="0" y2={toBottom ? '1' : '0'}>
          <Stop offset="0.04" stopColor="#000" stopOpacity="0" />
          <Stop offset="0.55" stopColor="#000" stopOpacity="0.82" />
          <Stop offset="1" stopColor="#000" stopOpacity="0.82" />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
    </Animated.View>
  );
}

const SCREEN_H = Dimensions.get('window').height;

// shared: a folder opened from someone's link. It isn't in My Archive, so instead of Delete it
// offers Save folder (onSaveCopy), and its suggestions have no "+".
export function Collection({ collection, onBack, onOpenPhoto, onAdd, onDelete, shared, onSaveCopy }) {
  const { barShift } = useFit();
  const [confirming, setConfirming] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [savedCopy, setSavedCopy] = useState(false);
  useEffect(() => {
    if (!linkCopied) return undefined;
    const timer = setTimeout(() => setLinkCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [linkCopied]);
  const photos = photosOf(collection);

  // Keep Rummaging: worked out once the page has swept in, from the folder as it was opened;
  // photos added with "+" then drop out of the list.
  const [suggested, setSuggested] = useState([]);
  const seedIds = useRef(collection.photos);
  useEffect(() => {
    let idle = null;
    const timer = setTimeout(() => {
      const run = () => setSuggested(suggestionsFor(seedIds.current));
      if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(run, { timeout: 300 });
      else run();
    }, SWEEP_IN.duration);
    return () => {
      clearTimeout(timer);
      if (idle !== null && typeof cancelIdleCallback === 'function') cancelIdleCallback(idle);
    };
  }, []);
  const suggestions = suggested.filter((p) => !collection.photos.includes(p.id));

  // Suggestions start faded (54%) and come up to full as they scroll into view.
  const [scrollY] = useState(() => new Animated.Value(0));
  const [sectionY, setSectionY] = useState(0);
  const sectionOpacity = scrollY.interpolate({
    inputRange: [Math.max(0, sectionY - SCREEN_H * 0.75), Math.max(1, sectionY - SCREEN_H * 0.4)],
    outputRange: [0.54, 1],
    extrapolate: 'clamp',
  });
  const years = photos.map((p) => p.year).filter(Boolean);
  const range = years.length ? ` · ${Math.min(...years)}–${Math.max(...years)}` : '';

  // Share sends a link to the folder itself (see folderLink.js).
  const share = () => shareFolder(collection).then((how) => how === 'copied' && setLinkCopied(true)).catch(() => {});

  return (
    <View style={[styles.root, { top: 0 - s(barShift) }]}>
      <Animated.ScrollView
        style={styles.detailScroll}
        contentContainerStyle={styles.detailContent}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: NATIVE })}
      >
        <T style={styles.colTitle}>{collection.name}</T>
        <T style={styles.colMeta}>{plural(photos.length)}{range}</T>
        <Masonry photos={photos} onPress={onOpenPhoto} style={styles.folderGrid} />
        {suggestions.length > 0 && (
          <Animated.View onLayout={(e) => setSectionY(e.nativeEvent.layout.y)} style={{ opacity: sectionOpacity }}>
            <T style={styles.keep}>Keep Rummaging</T>
            <Masonry photos={suggestions} onPress={onOpenPhoto} onAdd={shared ? undefined : onAdd} />
          </Animated.View>
        )}
      </Animated.ScrollView>
      {/* Top fade appears once the page scrolls; the bottom one sits behind the nav */}
      <Fade height={164} opacity={scrollY.interpolate({ inputRange: [0, 60], outputRange: [0, 1], extrapolate: 'clamp' })} />
      <Fade height={159} toBottom />
      <View style={styles.bar}>
        <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="Back" style={styles.back}><BackIcon /></Pressable>
        <View style={styles.barRight}>
          {shared ? (
            <PillButton label={savedCopy ? 'Saved' : 'Save folder'} on={savedCopy} onPress={() => { if (!savedCopy) { onSaveCopy(); setSavedCopy(true); } }}
              accessibilityLabel={savedCopy ? 'Saved to My Archive' : `Save ${collection.name} to My Archive`} />
          ) : (
            <PillButton label="Delete" onPress={() => setConfirming(true)} accessibilityLabel={`Delete the folder ${collection.name}`} />
          )}
          <PillButton label={linkCopied ? 'Link copied' : 'Share'} onPress={share} accessibilityLabel={`Share a link to ${collection.name}`} />
        </View>
      </View>
      {/* Deleting asks first; the photos themselves stay in Rummage. */}
      {confirming && (
        <Pressable style={styles.scrim} onPress={() => setConfirming(false)} accessibilityLabel="Cancel">
          <Pressable style={styles.confirm} onPress={() => {}} accessibilityRole="alert">
            <T style={styles.confirmTitle}>Delete “{collection.name}”?</T>
            <T style={styles.confirmText}>The folder goes away for good. Its {plural(collection.photos.length)} stay in Rummage.</T>
            <View style={styles.confirmRow}>
              <PillButton label="Cancel" onPress={() => setConfirming(false)} />
              <PillButton label="Delete" onPress={onDelete} style={styles.danger} accessibilityLabel={`Yes, delete ${collection.name}`} />
            </View>
          </Pressable>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: COLORS.ink },
  pageHead: { position: 'absolute', left: s(21), right: s(21), top: s(69), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pageTitle: { fontFamily: FONTS.serifBold, fontSize: s(30) },
  summary: { position: 'absolute', left: s(21), top: s(111), fontSize: s(14), color: COLORS.muted },
  cardScroll: { position: 'absolute', left: 0, right: 0, top: s(145), bottom: 0 },
  cards: { flexDirection: 'row', flexWrap: 'wrap', columnGap: s(17), rowGap: s(20), paddingLeft: s(21), paddingBottom: s(120), alignItems: 'flex-start' },
  card: { width: s(168) },
  cover: { flexDirection: 'row', gap: s(2), height: s(168), borderRadius: s(8), overflow: 'hidden', backgroundColor: COLORS.tile },
  coverMain: { width: s(111), height: s(168) },
  coverSide: { width: s(55), gap: s(2) },
  coverSmall: { width: s(55), height: s(83) },
  cardName: { marginTop: s(8), fontSize: s(18), lineHeight: s(22) },
  count: { fontSize: s(13), color: COLORS.muted },
  empty: { width: s(351), paddingTop: s(24), fontSize: s(17), lineHeight: s(23), color: COLORS.muted },
  bar: { position: 'absolute', left: s(21), right: s(21), top: s(59), height: s(38), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  barRight: { flexDirection: 'row', gap: s(8) },
  scrim: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', paddingHorizontal: s(28) },
  confirm: { padding: s(20), gap: s(10), borderRadius: s(14), borderWidth: 1, borderColor: '#333', backgroundColor: '#111' },
  confirmTitle: { fontFamily: FONTS.serifBold, fontSize: s(21), lineHeight: s(26) },
  confirmText: { fontSize: s(15), lineHeight: s(21), color: COLORS.soft },
  confirmRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: s(8), marginTop: s(6) },
  danger: { backgroundColor: COLORS.oxblood },
  back: { width: s(38), height: s(38), marginLeft: -s(7), alignItems: 'center', justifyContent: 'center' },
  // Scrolls under the top bar (behind a fade) rather than stopping below it
  detailScroll: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  detailContent: { paddingTop: s(113) },
  fade: { position: 'absolute', left: 0, right: 0 },
  colTitle: { fontFamily: FONTS.serifBold, fontSize: s(29), lineHeight: s(35), paddingHorizontal: s(21) },
  folderGrid: { paddingBottom: s(52) },
  keep: { paddingHorizontal: s(21), paddingBottom: s(11), fontSize: s(14), color: '#bebebe' },
  colMeta: { paddingTop: s(5), paddingBottom: s(16), paddingHorizontal: s(21), fontSize: s(14), color: COLORS.muted },
});
