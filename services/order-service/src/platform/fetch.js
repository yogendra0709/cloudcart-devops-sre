class DownstreamError extends Error {
  constructor(kind) {
    super(`Downstream request failed (${kind}).`);
    this.kind = kind;
  }
}

async function fetchJson(url, { timeoutMs, method = 'GET', headers = {}, body, ids, signal } = {}) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const requestHeaders = new Headers(headers);
  requestHeaders.set('accept', 'application/json');
  if (ids) {
    requestHeaders.set('x-request-id', ids.requestId);
    requestHeaders.set('x-correlation-id', ids.correlationId);
  }
  if (body !== undefined) requestHeaders.set('content-type', 'application/json');
  let response;
  let payload;
  try {
    response = await fetch(url, {
      method, headers: requestHeaders, redirect: 'manual',
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    payload = await response.text();
  } catch {
    throw new DownstreamError(timeout.aborted ? 'timeout' : 'unavailable');
  }
  try {
    return { status: response.status, body: payload ? JSON.parse(payload) : null };
  } catch {
    throw new DownstreamError('invalid_response');
  }
}

module.exports = { fetchJson, DownstreamError };
