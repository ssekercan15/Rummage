import { useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Platform, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { useFonts } from 'expo-font';
import { InriaSans_400Regular } from '@expo-google-fonts/inria-sans';
import {
  InriaSerif_400Regular,
  InriaSerif_400Regular_Italic,
  InriaSerif_700Bold,
  InriaSerif_700Bold_Italic,
} from '@expo-google-fonts/inria-serif';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BottomNav } from './src/components';
import { byId, newFilters, shuffledMix } from './src/library';
import { buildForYou, clearProfile, emptyProfile, loadProfile, recordCategory, recordOpen, recordReason, recordSave, saveProfile } from './src/profile';
import { Collection, Collections } from './src/screens/Archive';
import Explore from './src/screens/Explore';
import Onboarding from './src/screens/Onboarding';
import Photo from './src/screens/Photo';
import ProfileSheet from './src/screens/ProfileSheet';
import SaveSheet from './src/screens/SaveSheet';
import SwipeBack from './src/swipeBack';
import { loadFolders, saveFolders } from './src/folders';
import { folderFromAddress } from './src/folderLink';
import { WEB_MAX_WIDTH } from './src/theme';

// Keep at most ~200 MB of viewed photos on the phone; the least recently seen go first.
if (Platform.OS === 'ios') Image.configureCache({ maxDiskSize: 200 * 1024 * 1024 });

function Rummage({ savedProfile, savedFolders }) {
  // Each entry is a screen: { name: 'explore' | 'archive' | 'photo' | 'collection' | 'shared', id?, index?, folder? }.
  // Opened from a shared folder's link: that folder straight away, over the home page.
  const [stack, setStack] = useState(() => {
    const folder = folderFromAddress();
    return folder ? [{ name: 'explore' }, { name: 'shared', folder }] : [{ name: 'onboarding' }];
  });
  // Folders come back from the device; a new user starts with an empty Archive.
  const [collections, setCollections] = useState(() => savedFolders ?? []);
  useEffect(() => { saveFolders(collections); }, [collections]);
  // Fetch folder photos in the background, so My Archive's thumbnails are ready when it
  // opens instead of starting from grey (some archives take seconds per image).
  // Covers first, then the rest of each folder; each address only once per launch.
  const fetched = useRef(new Set());
  useEffect(() => {
    const urlsOf = (ids) => ids.map((id) => byId.get(id)?.file).filter((f) => f && /^https?:/.test(f) && !fetched.current.has(f));
    const covers = urlsOf(collections.flatMap((c) => c.photos.slice(0, 3)));
    const rest = urlsOf(collections.flatMap((c) => c.photos.slice(3)));
    [...covers, ...rest].forEach((f) => fetched.current.add(f));
    if (covers.length) Image.prefetch(covers, 'memory-disk').catch(() => {});
    if (rest.length) Image.prefetch(rest, 'memory-disk').catch(() => {});
  }, [collections]);
  const [profile, setProfile] = useState(savedProfile);
  // Worked out once per launch, so the grid doesn't reshuffle while someone is browsing.
  const launchFeed = useMemo(() => buildForYou(savedProfile), [savedProfile]);
  const [feed, setFeed] = useState(launchFeed);
  const [filters, setFilters] = useState(() => newFilters(savedProfile.reason, launchFeed));
  const [profileOpen, setProfileOpen] = useState(false);
  const [promptsOn, setPromptsOn] = useState(true);
  const [sheet, setSheet] = useState(null); // { photoId: string | null }

  const screen = stack[stack.length - 1];
  const push = (next) => setStack((st) => [...st, next]);
  const back = () => setStack((st) => (st.length > 1 ? st.slice(0, -1) : st));
  // Back arrows sweep the top screen away (same motion as swiping), then pop it.
  const sweepBack = useRef(null);
  const goBack = () => (sweepBack.current ? sweepBack.current() : back());
  const updateProfile = (change) => {
    setProfile((current) => {
      const next = change(current);
      saveProfile(next);
      return next;
    });
  };
  // list: ids of the grid the photo was tapped in, so the photo screen can swipe along it.
  const openPhoto = (id, list) => {
    updateProfile((p) => recordOpen(p, byId.get(id)));
    const at = list ? list.indexOf(id) : -1;
    push({ name: 'photo', id, start: id, list: at >= 0 ? list : null, at: at >= 0 ? at : null });
  };
  // Swiping on the photo screen swaps the photo in place; at changes only when moving along the grid.
  // start is the photo the person arrived at, so a set begins from it; moving within the set keeps it.
  const movePhoto = (id, at) => {
    updateProfile((p) => recordOpen(p, byId.get(id)));
    setStack((st) => {
      const top = st[st.length - 1];
      return [...st.slice(0, -1), { ...top, id, at: at ?? top.at, start: at != null ? id : top.start }];
    });
  };
  const startOver = () => {
    clearProfile();
    setProfile(emptyProfile());
    setFeed(null);
    setFilters(newFilters());
    setPromptsOn(true);
    setProfileOpen(false);
    setStack([{ name: 'onboarding' }]);
  };

  // Back to the home mix: no search or filters, the recommended order.
  // Pull to refresh on the home grid: deal a new mix (personal when there's enough history).
  const refreshHome = () => {
    const next = buildForYou(profile) ?? shuffledMix(filters.reason);
    setFeed(next);
    setFilters((f) => ({ ...f, feed: next }));
  };

  const goHome = () => {
    setFilters(newFilters(filters.reason, feed));
    setPromptsOn(true);
    setStack([{ name: 'explore' }]);
  };
  // The Explore tab refreshes home: no search or filters, back at the top, and a new mix
  // dealt with the same spinning logo as pulling down (Explore runs it when the count changes).
  // Coming back from My Archive is the exception: home is just as it was left.
  const [refreshSignal, setRefreshSignal] = useState(0);
  const goExplore = () => {
    if (stack[0].name === 'archive') { setStack([{ name: 'explore' }]); return; }
    goHome();
    setRefreshSignal((n) => n + 1);
  };

  // A subject tag on a photo opens Explore searching for that subject.
  const searchFor = (q) => {
    setFilters({ ...newFilters(filters.reason), q });
    setPromptsOn(false);
    setStack([{ name: 'explore' }]);
  };

  const toggleSaved = (index, photoId) => {
    if (!collections[index].photos.includes(photoId)) updateProfile((p) => recordSave(p, byId.get(photoId)));
    setCollections((all) => all.map((c, i) => {
      if (i !== index) return c;
      const saved = c.photos.includes(photoId);
      return { ...c, photos: saved ? c.photos.filter((id) => id !== photoId) : [photoId, ...c.photos] };
    }));
  };

  // Deleting a folder closes it and returns to My Archive in one step, so the folder's
  // screen never shows without its folder. The photos stay in Rummage.
  const deleteCollection = (index) => {
    setStack((st) => st.filter((e) => e.name !== 'collection' || e.index !== index)
      .map((e) => (e.name === 'collection' && e.index > index ? { ...e, index: e.index - 1 } : e)));
    setCollections((all) => all.filter((_, i) => i !== index));
  };
  // Saving a shared folder: a copy in My Archive, under a new name if that one is taken.
  const saveSharedFolder = (folder) => {
    setCollections((all) => {
      const taken = new Set(all.map((c) => c.name));
      let name = folder.name;
      for (let n = 2; taken.has(name); n += 1) name = `${folder.name} (${n})`;
      return [{ name, photos: folder.photos.slice() }, ...all];
    });
  };
  const createCollection = (name, photoId) => {
    setCollections((all) => (all.some((c) => c.name === name) ? all : [{ name, photos: photoId ? [photoId] : [] }, ...all]));
    if (!photoId) setSheet(null);
  };

  // Android's hardware back button
  const backState = useRef({});
  backState.current = { sheet, profileOpen, depth: stack.length };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (backState.current.sheet) { setSheet(null); return true; }
      if (backState.current.profileOpen) { setProfileOpen(false); return true; }
      if (backState.current.depth > 1) { back(); return true; }
      return false;
    });
    return () => sub.remove();
  }, []);

  if (screen.name === 'onboarding') {
    return (
      <Onboarding
        returning={profile.onboarded}
        onDone={(reason) => {
          if (!profile.onboarded) {
            updateProfile((p) => recordReason(p, reason));
            setFilters(newFilters(reason));
          }
          setStack([{ name: 'explore' }]);
        }}
      />
    );
  }

  const inArchive = stack[0].name === 'archive';
  return (
    <View style={styles.app}>
      {/* Screens stay mounted under the top one, so going back keeps your scroll position. */}
      <View style={StyleSheet.absoluteFill} pointerEvents={screen.name === 'explore' ? 'auto' : 'none'}>
        <Explore filters={filters} setFilters={setFilters} promptsOn={promptsOn} setPromptsOn={setPromptsOn} onOpenPhoto={openPhoto} onPickCategory={(label) => updateProfile((p) => recordCategory(p, label))} onOpenProfile={() => setProfileOpen(true)} onHome={goHome} onRefresh={refreshHome} refreshSignal={refreshSignal} />
      </View>
      {stack.map((entry, depth) => entry.name !== 'explore' && (
        // Any screen opened on top of another can be swiped right to go back.
        <SwipeBack key={`${depth}-${entry.name}`} enabled={depth > 0 && depth === stack.length - 1 && !sheet} sweepIn={depth > 0} onBack={back} backRef={depth === stack.length - 1 ? sweepBack : undefined} pointerEvents={depth === stack.length - 1 ? 'auto' : 'none'}>
          {entry.name === 'archive' && (
            <Collections collections={collections} onOpen={(index) => push({ name: 'collection', index })} onNew={() => setSheet({ photoId: null })} />
          )}
          {entry.name === 'collection' && (
            <Collection collection={collections[entry.index]} onBack={goBack} onOpenPhoto={openPhoto} onAdd={(id) => toggleSaved(entry.index, id)} onDelete={() => deleteCollection(entry.index)} />
          )}
          {entry.name === 'shared' && (
            <Collection collection={entry.folder} shared onSaveCopy={() => saveSharedFolder(entry.folder)} onBack={goBack} onOpenPhoto={openPhoto} />
          )}
          {entry.name === 'photo' && (
            <Photo photo={byId.get(entry.id)} setStart={entry.start} sequence={entry.list} at={entry.at} onMove={movePhoto} saved={collections.some((c) => c.photos.includes(entry.id))} onBack={goBack} onSave={() => setSheet({ photoId: entry.id })} onOpenPhoto={openPhoto} onSearch={searchFor} />
          )}
        </SwipeBack>
      ))}
      <BottomNav active={inArchive ? 'archive' : 'explore'} onExplore={goExplore} onArchive={() => setStack([{ name: 'archive' }])} />
      {sheet && (
        <SaveSheet
          photoId={sheet.photoId}
          collections={collections}
          onToggle={(index) => toggleSaved(index, sheet.photoId)}
          onCreate={(name) => createCollection(name, sheet.photoId)}
          onClose={() => setSheet(null)}
        />
      )}
      {profileOpen && <ProfileSheet profile={profile} onStartOver={startOver} onClose={() => setProfileOpen(false)} />}
    </View>
  );
}

export default function App() {
  // Topics and folders are read from the device before the app first draws.
  const [saved, setSaved] = useState(null);
  useEffect(() => {
    Promise.all([loadProfile(), loadFolders()]).then(([profile, folders]) => setSaved({ profile, folders }));
  }, []);
  const [fontsLoaded] = useFonts({
    InriaSans_400Regular,
    InriaSerif_400Regular,
    InriaSerif_400Regular_Italic,
    InriaSerif_700Bold,
    InriaSerif_700Bold_Italic,
  });

  return (
    <SafeAreaProvider>
      {/* In a desktop browser the app keeps phone width, centered on black (see theme.js). */}
      <View style={styles.backdrop}>
        <View style={[styles.app, Platform.OS === 'web' && styles.webColumn]}>
          <StatusBar style="light" />
          {fontsLoaded && saved && <Rummage savedProfile={saved.profile} savedFolders={saved.folders} />}
        </View>
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: '#000', overflow: 'hidden' },
  backdrop: { flex: 1, backgroundColor: '#000' },
  webColumn: { width: '100%', maxWidth: WEB_MAX_WIDTH, alignSelf: 'center' },
});
