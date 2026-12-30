/**
 * Central fetch wrapper for Admin Panel API requests.
 * Attaches httpOnly cookie credentials and redirects to /login on 401.
 */
export const adminFetch = async (url, options = {}) => {
  const { headers: extraHeaders, body, ...rest } = options;
  const isFormData = body instanceof FormData;

  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...extraHeaders,
  };

  const response = await fetch(url, {
    ...rest,
    headers,
    body,
    credentials: 'include',
  });

  if (response.status === 401) {
    window.location.href = '/login';
    return null;
  }

  return response;
};
