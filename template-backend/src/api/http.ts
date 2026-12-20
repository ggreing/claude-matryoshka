/**
 * How the screens talk to the app's server. Every call goes to /api, which the dev server sends on.
 *
 *   const list = await api<Booking[]>('GET', '/api/bookings');
 *   await api('POST', '/api/bookings', { name, day });
 *
 * An answer that is not 2xx throws an ApiError with a message that can be shown as it is.
 */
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
    throw new ApiError(0, '서버에 연결하지 못했습니다.');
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
    throw new ApiError(res.status, said || (res.status === 501 ? '아직 준비 중인 기능입니다.' : `요청이 실패했습니다 (${res.status}).`));
  }
  return data as T;
}
