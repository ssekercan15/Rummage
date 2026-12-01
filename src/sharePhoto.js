import { Platform, Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { File, Paths } from 'expo-file-system';

// Sharing a photo sends the picture itself (AirDrop, Messages, Save Image…), not just a link.
//
// The file shared is the photo screen's large image, except where an archive's "large" is
// its full original (The Met's run to tens of MB; Cleveland's print files to several), where
// the lighter copy is plenty to look at and send.
const HEAVY = /images\.metmuseum\.org\/.*\/original\/|clevelandart\.org\/.*_print\./;
const shareUrl = (photo) => {
  const large = photo.large && /^https?:/.test(photo.large) ? photo.large : null;
  return large && !HEAVY.test(large) ? large : photo.file;
};

// A file name people will recognise when it lands: the photo's title.
const fileName = (photo, type = 'image/jpeg') => {
  const base = photo.title.replace(/[\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Rummage photo';
  const ext = { 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[type] || 'jpg';
  return `${base}.${ext}`;
};

// Browsers can only read an image's bytes when its archive allows it. Two don't (the
// Internet Archive and the Cleveland Museum of Art), so their images come through the
// site's own relay (api/image.js), which only fetches from those two.
const RELAYED = /^https:\/\/([a-z0-9-]+\.)*(archive\.org|clevelandart\.org)\//;

async function imageBlob(url) {
  try {
    const direct = await fetch(url, { mode: 'cors' });
    if (direct.ok) return await direct.blob();
  } catch { /* falls through to the relay */ }
  if (!RELAYED.test(url)) throw new Error('image not readable');
  const relayed = await fetch(`/api/image?u=${encodeURIComponent(url)}`);
  if (!relayed.ok) throw new Error(`relay ${relayed.status}`);
  return relayed.blob();
}

// Getting the picture ready takes a moment, and browsers only open the share sheet straight
// after a tap. So each photo's file is prepared when its screen opens, and the tap shares
// what's ready. Kept for the few photos opened most recently.
const ready = new Map();
export function preparePhotoShare(photo) {
  if (!photo || ready.has(photo.id)) return;
  const url = shareUrl(photo);
  if (!url || !/^https?:/.test(url)) return;
  const job = Platform.OS === 'web'
    ? imageBlob(url).then((blob) => new window.File([blob], fileName(photo, blob.type), { type: blob.type || 'image/jpeg' }))
    : File.downloadFileAsync(url, new File(Paths.cache, `share-${photo.id.replace(/[^a-z0-9-]/gi, '')}.jpg`), { idempotent: true });
  job.catch(() => ready.delete(photo.id));
  ready.set(photo.id, job);
  if (ready.size > 6) ready.delete(ready.keys().next().value);
}

// Share a photo. Resolves to 'copied' when only the link could go (it's then on the
// clipboard), otherwise to 'shared' (or the person closed the sheet).
export async function sharePhoto(photo) {
  const link = [photo.title, photo.link].filter(Boolean).join('\n');
  preparePhotoShare(photo);
  const job = ready.get(photo.id);

  if (Platform.OS === 'web') {
    const file = job && await job.catch(() => null);
    if (file && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: photo.title });
        return 'shared';
      } catch (e) {
        if (e?.name === 'AbortError') return 'shared'; // closed the sheet
        // e.g. the sheet wouldn't open this long after the tap: offer the link instead
      }
    }
    if (navigator.share) {
      await navigator.share({ title: photo.title, text: photo.title, url: photo.link }).catch(() => {});
      return 'shared';
    }
    await Clipboard.setStringAsync(link);
    return 'copied';
  }

  const file = job && await job.catch(() => null);
  // iOS shares a local file as the image itself; Android's share sheet takes text only.
  if (file && Platform.OS === 'ios') await Share.share({ url: file.uri });
  else await Share.share({ message: link });
  return 'shared';
}
