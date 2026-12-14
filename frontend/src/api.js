export class ApiError extends Error {
  constructor(message, { status = 0, code, requestId } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

export function createApiClient(baseUrl, fetchImpl = globalThis.fetch) {
  return async function request(path, { method = 'GET', token, body, signal } = {}) {
    if (!baseUrl) {
      throw new ApiError('The storefront API URL is missing. Set VITE_API_BASE_URL to the gateway origin.', {
        code: 'MISSING_API_URL',
      });
    }

    const headers = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    let response;
    try {
      response = await fetchImpl(`${baseUrl.replace(/\/+$/, '')}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'omit',
        signal,
      });
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new ApiError('Could not reach CloudCart. Check your connection and try again.', { code: 'NETWORK_ERROR' });
    }

    if (response.status === 204) return null;
    const requestId = response.headers.get('x-request-id') || undefined;
    let data;
    try {
      data = await response.json();
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new ApiError('CloudCart returned an unreadable response.', {
        status: response.status,
        code: 'INVALID_RESPONSE',
        requestId,
      });
    }

    if (!response.ok) {
      throw new ApiError(data?.error?.message || 'CloudCart could not complete the request.', {
        status: response.status,
        code: data?.error?.code,
        requestId: requestId || data?.requestId,
      });
    }
    if (!data || typeof data !== 'object') {
      throw new ApiError('CloudCart returned an unreadable response.', {
        status: response.status,
        code: 'INVALID_RESPONSE',
        requestId,
      });
    }
    return data;
  };
}

export const request = createApiClient(import.meta.env?.VITE_API_BASE_URL);
