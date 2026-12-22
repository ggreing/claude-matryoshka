/**
 * How the screens talk to the app's server. Every call goes to /api, which the dev server sends on.
 *
 *   const list = await api<Booking[]>('GET', '/api/bookings');
 *   await api('POST', '/api/bookings', { name, day });
 *
 * An answer that is not 2xx throws an ApiError with a message that can be shown as it is.
 */
/** What the app's users read when a request fails: the Worker writes these in the app's language. */
export const SAY = {
  offline: 'Could not reach the server.',
  notYet: 'This is not ready yet.',
  failed: (status: number) => `Something went wrong (${status}).`,
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, SAY.offline);
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const said = data && typeof data === 'object' && 'error' in data ? String((data as { error: unknown }).error) : '';
    // A route's own words for a request it turns down (400 to 499) are shown as they are; anything else gets a sentence from SAY.
    const own = res.status >= 400 && res.status < 500 && res.status !== 404 ? said : '';
    throw new ApiError(res.status, own || (res.status === 501 ? SAY.notYet : SAY.failed(res.status)));
  }
  return data as T;
}
