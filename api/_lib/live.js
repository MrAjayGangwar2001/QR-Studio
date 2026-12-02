import { createService } from './service.js';
import { blobStorage } from './storage.js';

export const service = createService({ storage: blobStorage(process.env), env: process.env });
