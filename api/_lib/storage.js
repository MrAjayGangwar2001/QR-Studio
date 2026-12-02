// The private Vercel Blob store connected to this project.

import {
  del, get, issueSignedToken, list, parseStoreIdFromDelegationToken, presignUrl,
} from '@vercel/blob';

const TYPE = 'application/octet-stream';

export function blobStorage(env) {
  return {
    configured: Boolean(env.BLOB_STORE_ID || env.BLOB_READ_WRITE_TOKEN),

    async list() {
      const files = [];
      let cursor;
      do {
        const page = await list({ limit: 1000, cursor });
        for (const blob of page.blobs) {
          files.push({ pathname: blob.pathname, size: blob.size, uploadedAt: new Date(blob.uploadedAt).getTime() });
        }
        cursor = page.hasMore ? page.cursor : undefined;
      } while (cursor);
      return files;
    },

    /** A short lived address to which the app can send exactly this one file. */
    async signUpload(pathname, size, validUntil) {
      const limits = { allowedContentTypes: [TYPE], maximumSizeInBytes: size };
      const token = await issueSignedToken({ pathname, operations: ['put'], validUntil, ...limits });
      const { presignedUrl } = await presignUrl(token, {
        operation: 'put',
        pathname,
        access: 'private',
        addRandomSuffix: false,
        allowOverwrite: false,
        ...limits,
      });
      // The app sends these headers as they are, so they can be changed here
      // without a new app version. They match what the storage library sends.
      return {
        url: presignedUrl,
        headers: {
          'content-type': TYPE,
          'x-content-type': TYPE,
          'x-vercel-blob-access': 'private',
          'x-vercel-blob-store-id': parseStoreIdFromDelegationToken(token.delegationToken),
          'x-api-version': '13',
        },
      };
    },

    async read(pathname) {
      // Not from the cache: a revoked code must stop working at once.
      const found = await get(pathname, { access: 'private', useCache: false });
      if (!found || found.statusCode !== 200) return null;
      return { stream: found.stream };
    },

    async remove(pathnames) {
      if (pathnames.length) await del(pathnames);
    },
  };
}
