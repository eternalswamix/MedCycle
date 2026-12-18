const API_BASE_URL = import.meta.env.VITE_API_BASE_URL;

export async function apiRequest(path, organizationId, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Organization-Id': organizationId,
      ...options.headers,
    },
  });

  const result = await response.json();

  if (!response.ok) {
    throw new Error(result.message || result.error || `API error: ${response.status}`);
  }

  return result;
}
