const token = () => localStorage.getItem('wealthbridge-token');

export async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set('X-WealthBridge-Request', '1');
  const request = { ...options, headers, credentials: 'same-origin' };
  if (token()) headers.set('Authorization', `Bearer ${token()}`);
  if (options.body && !(options.body instanceof FormData) && typeof options.body !== 'string') {
    headers.set('Content-Type', 'application/json');
    request.body = JSON.stringify(options.body);
  }
  const response = await fetch(`/api${path}`, request);
  const contentType = response.headers.get('content-type') || '';
  if (!response.ok) {
    const body = contentType.includes('application/json') ? await response.json() : null;
    throw new Error(body?.message || `Request failed (${response.status}).`);
  }
  if (response.status === 204) return null;
  return contentType.includes('application/json') ? response.json() : response;
}

export async function downloadDocument(applicationId, documentId, filename) {
  const response = await fetch(`/api/applications/${applicationId}/documents/${documentId}`, {
    headers: token() ? { Authorization: `Bearer ${token()}` } : {}
  });
  if (!response.ok) throw new Error('Document download failed.');
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename || 'application-document';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
