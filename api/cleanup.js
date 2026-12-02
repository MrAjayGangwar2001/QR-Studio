import { service } from './_lib/live.js';

export function GET(request) {
  return service.cleanup(request);
}
