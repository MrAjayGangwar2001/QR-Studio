/** Fills in the newest app version, size and download link from release.json. */
export async function loadRelease() {
  try {
    const response = await fetch('release.json', { cache: 'no-cache' });
    if (!response.ok) return;
    const release = await response.json();
    if (!/^download\/[A-Za-z0-9._-]+\.apk$/.test(release.file)) return;
    const size = (release.bytes / 1000000).toFixed(1) + ' MB';
    for (const link of document.querySelectorAll('[data-download]')) {
      link.setAttribute('href', release.file);
      link.setAttribute('download', release.file.split('/').pop());
    }
    for (const node of document.querySelectorAll('[data-version]')) node.textContent = release.version;
    for (const node of document.querySelectorAll('[data-size]')) node.textContent = size;
  } catch {
    // The page keeps the details written into it.
  }
}

/** Lets the pages open again without internet after the first visit. */
export function keepOffline() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
