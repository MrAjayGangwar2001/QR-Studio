import { service } from './_lib/live.js';

export function POST(request) {
  return service.revoke(request);
}
